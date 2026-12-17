import { randomUUID } from 'node:crypto';
import { readOwnField } from '../../shared/own-field';
import type {
  RestoreCandidateView,
  RestoreChannelErrorCode,
  RestoreCopyKind,
  RestoreErrorCode,
  RestoreStarted,
} from '../../shared/restore';
import { fail, ok, type Result } from '../../shared/result';
import { PASSWORD_INPUT_MAX_LENGTH } from '../../shared/rules/password';
import { SecurityError } from '../../shared/security';
import { readBackupFolder } from '../backup/settings';
import { localToday } from '../clock';
import type { DatabaseKey } from '../db/database-key';
import type { AppDatabase } from '../db/open';
import { logError } from '../error-log/error-log';
import { readToday } from '../handler-input';
import type { AttemptLimiter } from '../security/attempts';
import { KeyFileError } from '../security/key-file';
import {
  describeExternalCandidate,
  inspectEncryptedCopy,
  listRestoreCandidates,
  type ProbedCopy,
  probeCopy,
  type RestoreCandidate,
  removeLeftoverCheckingFolder,
  viewFieldsOf,
} from './inspect';
import {
  PROBLEM_CODES,
  type RestoreOptions,
  restoreFailureMessage,
  restoreFromCopy,
} from './restore';
import { unlockCopyKey } from './unlock-copy';

export const TOKEN_LIFETIME_MS = 30 * 60 * 1000;
const MAX_TOKEN_LENGTH = 64;

const CHANNEL_MESSAGES: Record<RestoreChannelErrorCode, string> = {
  'restore-id-invalid':
    'La copia elegida ya no está disponible en la lista. Volvé a abrir la lista de copias y elegila de nuevo.',
  'restore-file-not-chosen': 'No se eligió ninguna copia.',
  'restore-secret-invalid': 'Escribí la contraseña o el código de recuperación de esa copia.',
  'restore-unlock-unavailable':
    'Abrir una copia con contraseña no está disponible en este momento.',
};

const LIST_FAILED =
  'No se pudo leer la lista de copias. Probá de nuevo; si sigue pasando, avisá al soporte.';
const CHOOSE_FAILED =
  'No se pudo abrir la copia elegida. Probá de nuevo; si sigue pasando, avisá al soporte.';
const TODAY_FAILED = 'No se pudo leer la fecha de la computadora. Revisá el reloj.';
const IN_PROGRESS = 'Ya hay una restauración en curso.';
const DISABLED_FICTITIOUS = 'Con datos ficticios no se puede restaurar.';

const channelFailure = (code: RestoreChannelErrorCode) => fail(code, CHANNEL_MESSAGES[code]);

export interface CopyMeta {
  kind: RestoreCopyKind;
  date: string | null;
}

export interface CopyTokens {
  replaceListed: (copies: Array<CopyMeta & { path: string }>) => string[];
  addExternal: (path: string) => string;
  pathOf: (token: unknown) => string | null;
  metaOf: (token: unknown) => CopyMeta | null;
  setCopyKey: (token: unknown, key: DatabaseKey) => boolean;
  copyKeyOf: (token: unknown) => DatabaseKey | undefined;
  clear: () => void;
}

export function createCopyTokens(now: () => number = Date.now): CopyTokens {
  const paths = new Map<
    string,
    CopyMeta & { path: string; expiresAt: number; copyKey?: DatabaseKey }
  >();
  const listedTokens = new Set<string>();
  let externalToken: string | null = null;

  function issue(path: string, meta: CopyMeta): string {
    const token = randomUUID();
    paths.set(token, { path, ...meta, expiresAt: now() + TOKEN_LIFETIME_MS });
    return token;
  }

  function discard(token: string): void {
    paths.get(token)?.copyKey?.fill(0);
    paths.delete(token);
  }

  function forget(token: string): void {
    discard(token);
    listedTokens.delete(token);
  }

  function liveEntry(token: unknown) {
    if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      return undefined;
    }
    const entry = paths.get(token);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= now()) {
      forget(token);
      return undefined;
    }
    return entry;
  }

  return {
    replaceListed: (copies) => {
      for (const token of listedTokens) forget(token);
      return copies.map(({ path, kind, date }) => {
        const token = issue(path, { kind, date });
        listedTokens.add(token);
        return token;
      });
    },
    addExternal: (path) => {
      if (externalToken !== null) discard(externalToken);
      externalToken = issue(path, { kind: 'external', date: null });
      return externalToken;
    },
    pathOf: (token) => liveEntry(token)?.path ?? null,
    metaOf: (token) => {
      const entry = liveEntry(token);
      return entry === undefined ? null : { kind: entry.kind, date: entry.date };
    },
    setCopyKey: (token, key) => {
      const entry = liveEntry(token);
      if (entry === undefined) return false;
      entry.copyKey?.fill(0);
      entry.copyKey = key;
      return true;
    },
    copyKeyOf: (token) => liveEntry(token)?.copyKey,
    clear: () => {
      for (const token of [...paths.keys()]) discard(token);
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
  attempts?: AttemptLimiter;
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
    const tokens = context.tokens.replaceListed(candidates);
    return ok(candidates.map((candidate, index) => toView(candidate, tokens[index] ?? '')));
  } catch (error) {
    logError('restore:listCopies', 'restore-failed', error);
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
  } catch (error) {
    logError('restore:chooseFile', 'restore-failed', error);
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
    copyKey: context.tokens.copyKeyOf(readOwnField(input, 'id')),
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

function readSecret(input: unknown): string | null {
  const secret = readOwnField(input, 'secret');
  if (typeof secret !== 'string' || secret.length === 0) return null;
  return secret.length > PASSWORD_INPUT_MAX_LENGTH ? null : secret;
}

function viewOf(token: string, meta: CopyMeta, probed: ProbedCopy): RestoreCandidateView {
  const { schemaVersion, contactCount, chargeCount, problem, protection } = viewFieldsOf(probed);
  return {
    id: token,
    kind: meta.kind,
    date: meta.date,
    schemaVersion,
    contactCount,
    chargeCount,
    problem,
    protection,
  };
}

const unlockFailure = (code: RestoreErrorCode, seconds = 0) =>
  fail(
    code,
    code === 'restore-too-many-attempts'
      ? `${restoreFailureMessage(code)} Faltan ${seconds} segundos.`
      : restoreFailureMessage(code),
  );

function failureOfUnlock(error: unknown): Result<never> {
  if (error instanceof SecurityError) {
    if (error.code === 'too-many-attempts') {
      return unlockFailure('restore-too-many-attempts', error.waitSeconds);
    }
    return unlockFailure('restore-wrong-secret');
  }
  if (error instanceof KeyFileError) {
    if (error.kind === 'key-file-missing') return unlockFailure('restore-copy-missing-key-file');
    if (error.kind === 'key-file-unreadable') return unlockFailure('restore-copy-unreadable');
    if (error.kind === 'key-file-unsupported-version') {
      return unlockFailure('restore-copy-newer-version');
    }
    if (error.kind === 'key-file-damaged') return unlockFailure('restore-copy-invalid');
  }
  if (!(error instanceof KeyFileError)) {
    logError('restore:unlockCopy', 'restore-failed', error);
  }
  return unlockFailure('restore-failed');
}

export async function unlockRestoreCopyHandler(
  context: RestoreContext,
  input: unknown,
): Promise<Result<RestoreCandidateView>> {
  const { key, attempts, tokens, dataFolder, engineOverrides } = context;
  if (context.usesFictitiousData) return fail('restore-disabled-fictitious', DISABLED_FICTITIOUS);
  if (key === undefined || attempts === undefined) {
    return channelFailure('restore-unlock-unavailable');
  }
  const token = readOwnField(input, 'id');
  const copyPath = tokens.pathOf(token);
  const meta = tokens.metaOf(token);
  if (copyPath === null || meta === null || typeof token !== 'string') {
    return channelFailure('restore-id-invalid');
  }
  const secret = readSecret(input);
  if (secret === null) return channelFailure('restore-secret-invalid');
  let copyKey: DatabaseKey | undefined;
  try {
    const probed = probeCopy(copyPath, { key, dataFolder, ...engineOverrides });
    if (probed.protection === 'missing-key-file') {
      return unlockFailure('restore-copy-missing-key-file');
    }
    if (probed.protection !== 'needs-secret') return ok(viewOf(token, meta, probed));
    copyKey = await attempts.run(() => unlockCopyKey(copyPath, secret));
    const inspection = inspectEncryptedCopy(
      copyPath,
      copyKey,
      dataFolder,
      engineOverrides?.appSchemaVersion,
      engineOverrides?.maxInspectableBytes,
    );
    if (!inspection.ok) {
      copyKey.fill(0);
      return unlockFailure(
        inspection.problem === 'wrong-key'
          ? 'restore-copy-invalid'
          : PROBLEM_CODES[inspection.problem],
      );
    }
    if (!tokens.setCopyKey(token, copyKey)) {
      copyKey.fill(0);
      return channelFailure('restore-id-invalid');
    }
    return ok(viewOf(token, meta, { protection: 'needs-secret', inspection }));
  } catch (error) {
    copyKey?.fill(0);
    return failureOfUnlock(error);
  }
}
