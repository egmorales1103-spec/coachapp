import { randomUUID } from 'node:crypto';
import { readOwnField } from '../../shared/own-field';
import type {
  RestoreCandidateView,
  RestoreChannelErrorCode,
  RestoreStarted,
} from '../../shared/restore';
import { fail, ok, type Result } from '../../shared/result';
import { readBackupFolder } from '../backup/settings';
import { localToday } from '../clock';
import type { DatabaseKey } from '../db/database-key';
import type { AppDatabase } from '../db/open';
import { readToday } from '../handler-input';
import {
  describeExternalCandidate,
  listRestoreCandidates,
  type RestoreCandidate,
  removeLeftoverCheckingFolder,
} from './inspect';
import { type RestoreOptions, restoreFromCopy } from './restore';

export const TOKEN_LIFETIME_MS = 30 * 60 * 1000;
const MAX_TOKEN_LENGTH = 64;

const CHANNEL_MESSAGES: Record<RestoreChannelErrorCode, string> = {
  'restore-id-invalid':
    'La copia elegida ya no está disponible en la lista. Volvé a abrir la lista de copias y elegila de nuevo.',
  'restore-file-not-chosen': 'No se eligió ninguna copia.',
};

const LIST_FAILED =
  'No se pudo leer la lista de copias. Probá de nuevo; si sigue pasando, avisá al soporte.';
const CHOOSE_FAILED =
  'No se pudo abrir la copia elegida. Probá de nuevo; si sigue pasando, avisá al soporte.';
const TODAY_FAILED = 'No se pudo leer la fecha de la computadora. Revisá el reloj.';
const IN_PROGRESS = 'Ya hay una restauración en curso.';
const DISABLED_FICTITIOUS = 'Con datos ficticios no se puede restaurar.';

const channelFailure = (code: RestoreChannelErrorCode) => fail(code, CHANNEL_MESSAGES[code]);

export interface CopyTokens {
  replaceListed: (paths: string[]) => string[];
  addExternal: (path: string) => string;
  pathOf: (token: unknown) => string | null;
  clear: () => void;
}

export function createCopyTokens(now: () => number = Date.now): CopyTokens {
  const paths = new Map<string, { path: string; expiresAt: number }>();
  const listedTokens = new Set<string>();
  let externalToken: string | null = null;

  function issue(path: string): string {
    const token = randomUUID();
    paths.set(token, { path, expiresAt: now() + TOKEN_LIFETIME_MS });
    return token;
  }

  function forget(token: string): void {
    paths.delete(token);
    listedTokens.delete(token);
  }

  return {
    replaceListed: (listedPaths) => {
      for (const token of listedTokens) forget(token);
      return listedPaths.map((path) => {
        const token = issue(path);
        listedTokens.add(token);
        return token;
      });
    },
    addExternal: (path) => {
      if (externalToken !== null) paths.delete(externalToken);
      externalToken = issue(path);
      return externalToken;
    },
    pathOf: (token) => {
      if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
        return null;
      }
      const entry = paths.get(token);
      if (entry === undefined) return null;
      if (entry.expiresAt <= now()) {
        forget(token);
        return null;
      }
      return entry.path;
    },
    clear: () => {
      paths.clear();
      listedTokens.clear();
      externalToken = null;
    },
  };
}

export interface RestoreContext {
  db: AppDatabase;
  settingsPath: string;
  dataFolder: string;
  isDevelopment: boolean;
  usesFictitiousData: boolean;
  tokens: CopyTokens;
  pickFile: () => Promise<string | null>;
  showFailureNotice: (message: string) => Promise<void>;
  stopDayWatcher: () => void;
  restartApp: () => void;
  key?: DatabaseKey;
  keyFilePath?: string;
  today?: () => string;
  engineOverrides?: Pick<
    RestoreOptions,
    'appSchemaVersion' | 'maxInspectableBytes' | 'freeBytesIn'
  >;
}

const restartingDatabases = new WeakSet<AppDatabase>();

function toView(candidate: RestoreCandidate, token: string): RestoreCandidateView {
  return {
    id: token,
    kind: candidate.kind,
    date: candidate.date,
    schemaVersion: candidate.schemaVersion,
    contactCount: candidate.contactCount,
    chargeCount: candidate.chargeCount,
    problem: candidate.problem,
    protection: candidate.protection,
  };
}

export function listRestoreCopiesHandler(context: RestoreContext): Result<RestoreCandidateView[]> {
  removeLeftoverCheckingFolder(context.dataFolder);
  try {
    const candidates = listRestoreCandidates({
      dataFolder: context.dataFolder,
      backupFolder: readBackupFolder(context.settingsPath, context.dataFolder),
      key: context.key,
      ...context.engineOverrides,
    });
    const tokens = context.tokens.replaceListed(candidates.map((candidate) => candidate.path));
    return ok(candidates.map((candidate, index) => toView(candidate, tokens[index] ?? '')));
  } catch {
    return fail('restore-failed', LIST_FAILED);
  }
}

export async function chooseRestoreFileHandler(
  context: RestoreContext,
): Promise<Result<RestoreCandidateView>> {
  if (context.usesFictitiousData) return fail('restore-disabled-fictitious', DISABLED_FICTITIOUS);
  try {
    const picked = await context.pickFile();
    if (picked === null) return channelFailure('restore-file-not-chosen');
    const candidate = describeExternalCandidate(picked, {
      key: context.key,
      dataFolder: context.dataFolder,
      appSchemaVersion: context.engineOverrides?.appSchemaVersion,
      maxInspectableBytes: context.engineOverrides?.maxInspectableBytes,
    });
    return ok(toView(candidate, context.tokens.addExternal(picked)));
  } catch {
    return fail('restore-failed', CHOOSE_FAILED);
  }
}

export async function restoreCopyHandler(
  context: RestoreContext,
  input: unknown,
): Promise<Result<RestoreStarted>> {
  const { db } = context;
  if (context.usesFictitiousData) return fail('restore-disabled-fictitious', DISABLED_FICTITIOUS);
  if (restartingDatabases.has(db) || !db.open) return fail('restore-in-progress', IN_PROGRESS);
  const copyPath = context.tokens.pathOf(readOwnField(input, 'id'));
  if (copyPath === null) return channelFailure('restore-id-invalid');
  const today = readToday(context.today ?? localToday);
  if (!today.ok) return fail('restore-failed', TODAY_FAILED);

  const result = restoreFromCopy(db, {
    copyPath,
    dataFilePath: db.name,
    today: today.value,
    isDevelopment: context.isDevelopment,
    usesFictitiousData: context.usesFictitiousData,
    key: context.key,
    keyFilePath: context.keyFilePath,
    ...context.engineOverrides,
  });

  if (!result.ok && !result.databaseClosed) return fail(result.code, result.message);

  restartingDatabases.add(db);
  context.tokens.clear();
  context.stopDayWatcher();
  if (result.ok) {
    context.restartApp();
    return ok({ restarting: true });
  }
  try {
    await context.showFailureNotice(result.message);
  } finally {
    context.restartApp();
  }
  return fail(result.code, result.message);
}
