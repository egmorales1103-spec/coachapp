import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import type {
  RestoreCandidateView,
  RestoreCopyKind,
  RestoreCopyProblem,
  RestoreCopyProtection,
} from '../../shared/restore';
import { listFileNames } from '../backup/folder';
import { parseCopyName } from '../backup/rules';
import { KEY_FILE_SUFFIX } from '../backup/verified-copy';
import type { DatabaseKey } from '../db/database-key';
import { openEncryptedReadOnly } from '../db/encrypted-export';
import { isPlainSqliteFile } from '../db/file-header';
import { MIGRATIONS } from '../db/migrations';
import { logError } from '../error-log/error-log';

export const REQUIRED_TABLES = ['contacts', 'memberships', 'charges'] as const;

export type CopyProblem = 'missing' | 'invalid' | 'unreadable' | 'too-large' | 'newer-version';

export type CopyInspection =
  | { ok: true; schemaVersion: number; contactCount: number; chargeCount: number }
  | { ok: false; problem: CopyProblem };

const UNREADABLE_SQLITE_CODE = /^SQLITE_(BUSY|LOCKED|CANTOPEN|PERM|READONLY|IOERR|AUTH)/;

export const MAX_INSPECTABLE_COPY_BYTES = 200 * 1024 * 1024;

export const CURRENT_SCHEMA_VERSION = MIGRATIONS.length;

export const CHECKING_FOLDER_NAME = 'comprobando';
const CHECKED_COPY_NAME = 'copia.db';

function classifyFailure(error: unknown): CopyProblem {
  const code = (error as { code?: unknown }).code;
  if (code === 'ENOENT') return 'missing';
  if (
    typeof code === 'string' &&
    (UNREADABLE_SQLITE_CODE.test(code) ||
      /^E(BUSY|PERM|ACCES|NOSPC|NOTDIR|EXIST|NOTEMPTY)/.test(code))
  ) {
    return 'unreadable';
  }
  return 'invalid';
}

const UNUSABLE_DATABASE_CODE = /^SQLITE_(NOTADB|CORRUPT)/;

function isUnusableDatabase(error: unknown): boolean {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && UNUSABLE_DATABASE_CODE.test(code);
}

function problemOfFailure(error: unknown): CopyProblem {
  const problem = classifyFailure(error);
  if (problem === 'unreadable') logError('restore', 'copy-unreadable', error);
  if (problem === 'invalid' && !isUnusableDatabase(error)) {
    logError('restore', 'copy-check-failed', error);
  }
  return problem;
}

const JOURNAL_MODE_BYTES = [18, 19] as const;

function asRollbackJournalImage(image: Buffer): Buffer {
  for (const offset of JOURNAL_MODE_BYTES) if (image[offset] === 2) image[offset] = 1;
  return image;
}

function countRows(db: Database.Database, table: string): number {
  return db.prepare<[], number>(`SELECT COUNT(*) FROM ${table}`).pluck().get() ?? 0;
}

function hasRequiredTables(db: Database.Database): boolean {
  const names = new Set(
    db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all(),
  );
  return REQUIRED_TABLES.every((table) => names.has(table));
}

function readOpenCopy(copy: Database.Database, appSchemaVersion: number): CopyInspection {
  const schemaVersion = copy.pragma('user_version', { simple: true }) as number;
  if (schemaVersion > appSchemaVersion) return { ok: false, problem: 'newer-version' };
  if (copy.pragma('integrity_check', { simple: true }) !== 'ok') {
    return { ok: false, problem: 'invalid' };
  }
  if (schemaVersion < 1 || !hasRequiredTables(copy)) return { ok: false, problem: 'invalid' };
  return {
    ok: true,
    schemaVersion,
    contactCount: countRows(copy, 'contacts'),
    chargeCount: countRows(copy, 'charges'),
  };
}

function sizeProblemOf(copyPath: string, maxBytes: number): CopyProblem | null {
  const stats = lstatSync(copyPath);
  if (!stats.isFile()) return 'invalid';
  return stats.size > maxBytes ? 'too-large' : null;
}

export function openCopyImage(copyPath: string): Database.Database {
  return new Database(asRollbackJournalImage(readFileSync(copyPath)));
}

export function inspectCopy(
  copyPath: string,
  appSchemaVersion: number = CURRENT_SCHEMA_VERSION,
  maxBytes: number = MAX_INSPECTABLE_COPY_BYTES,
): CopyInspection {
  let copy: Database.Database | undefined;
  try {
    const problem = sizeProblemOf(copyPath, maxBytes);
    if (problem !== null) return { ok: false, problem };
    copy = openCopyImage(copyPath);
    return readOpenCopy(copy, appSchemaVersion);
  } catch (error) {
    return { ok: false, problem: problemOfFailure(error) };
  } finally {
    copy?.close();
  }
}

export type EncryptedInspection = CopyInspection | { ok: false; problem: 'wrong-key' };

const FOLDER_NOT_EMPTY_CODES = new Set(['ENOTEMPTY', 'EEXIST', 'ENOENT']);

function removeEmptyFolder(folder: string): void {
  try {
    rmdirSync(folder);
  } catch (error) {
    if (!FOLDER_NOT_EMPTY_CODES.has((error as { code?: string }).code ?? '')) throw error;
  }
}

export function withCheckingCopy<T>(
  copyPath: string,
  dataFolder: string,
  use: (checkingPath: string) => T,
): T {
  const checkingFolder = join(dataFolder, CHECKING_FOLDER_NAME);
  const folder = join(checkingFolder, randomUUID());
  mkdirSync(folder, { recursive: true });
  try {
    const checkingPath = join(folder, CHECKED_COPY_NAME);
    copyFileSync(copyPath, checkingPath);
    return use(checkingPath);
  } finally {
    rmSync(folder, { recursive: true, force: true });
    removeEmptyFolder(checkingFolder);
  }
}

export function removeLeftoverCheckingFolder(dataFolder: string): void {
  try {
    rmSync(join(dataFolder, CHECKING_FOLDER_NAME), { recursive: true, force: true });
  } catch (error) {
    logError('restore', 'checking-folder-left', error);
  }
}

function isNotADatabase(error: unknown): boolean {
  return error instanceof Database.SqliteError && error.code === 'SQLITE_NOTADB';
}

export function inspectEncryptedCopy(
  copyPath: string,
  key: DatabaseKey,
  dataFolder: string,
  appSchemaVersion: number = CURRENT_SCHEMA_VERSION,
  maxBytes: number = MAX_INSPECTABLE_COPY_BYTES,
): EncryptedInspection {
  try {
    const problem = sizeProblemOf(copyPath, maxBytes);
    if (problem !== null) return { ok: false, problem };
    return withCheckingCopy(copyPath, dataFolder, (checkingPath) => {
      let copy: Database.Database | undefined;
      try {
        copy = openEncryptedReadOnly(checkingPath, key);
        return readOpenCopy(copy, appSchemaVersion);
      } catch (error) {
        if (isNotADatabase(error)) return { ok: false, problem: 'wrong-key' } as const;
        throw error;
      } finally {
        copy?.close();
      }
    });
  } catch (error) {
    return { ok: false, problem: problemOfFailure(error) };
  }
}

export interface ProbeOptions {
  key?: DatabaseKey;
  dataFolder: string;
  appSchemaVersion?: number;
  maxInspectableBytes?: number;
}

export interface ProbedCopy {
  protection: RestoreCopyProtection;
  inspection: CopyInspection | null;
}

function hasKeyFileBeside(copyPath: string): boolean {
  try {
    return statSync(`${copyPath}${KEY_FILE_SUFFIX}`).isFile();
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return false;
    throw error;
  }
}

export function probeCopy(copyPath: string, options: ProbeOptions): ProbedCopy {
  const { key, dataFolder, appSchemaVersion, maxInspectableBytes } = options;
  if (key === undefined) {
    return {
      protection: 'this-installation',
      inspection: inspectCopy(copyPath, appSchemaVersion, maxInspectableBytes),
    };
  }
  try {
    if (isPlainSqliteFile(copyPath)) {
      return {
        protection: 'unencrypted',
        inspection: inspectCopy(copyPath, appSchemaVersion, maxInspectableBytes),
      };
    }
    const inspection = inspectEncryptedCopy(
      copyPath,
      key,
      dataFolder,
      appSchemaVersion,
      maxInspectableBytes,
    );
    if (inspection.ok || inspection.problem !== 'wrong-key') {
      return { protection: 'this-installation', inspection };
    }
    return {
      protection: hasKeyFileBeside(copyPath) ? 'needs-secret' : 'missing-key-file',
      inspection: null,
    };
  } catch (error) {
    return {
      protection: 'this-installation',
      inspection: { ok: false, problem: problemOfFailure(error) },
    };
  }
}

export interface RestoreCandidate extends RestoreCandidateView {
  path: string;
  name: string;
}

export interface ListCandidatesOptions {
  dataFolder: string;
  backupFolder: string | null;
  key?: DatabaseKey;
  appSchemaVersion?: number;
  maxInspectableBytes?: number;
}

function namesIn(folder: string): string[] {
  try {
    return statSync(folder).isDirectory() ? listFileNames(folder) : [];
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return [];
    throw error;
  }
}

function viewProblemOf(problem: CopyProblem): RestoreCopyProblem {
  if (problem === 'newer-version' || problem === 'too-large') return problem;
  return 'unreadable';
}

export function viewFieldsOf(probed: ProbedCopy) {
  const { inspection, protection } = probed;
  if (inspection === null) {
    return {
      schemaVersion: null,
      contactCount: null,
      chargeCount: null,
      problem: null,
      protection,
    };
  }
  if (inspection.ok) {
    const { schemaVersion, contactCount, chargeCount } = inspection;
    return { schemaVersion, contactCount, chargeCount, problem: null, protection };
  }
  return {
    schemaVersion: null,
    contactCount: null,
    chargeCount: null,
    problem: viewProblemOf(inspection.problem),
    protection,
  };
}

function describeCandidate(
  folder: string,
  name: string,
  source: 'backup' | 'data',
  kind: Exclude<RestoreCopyKind, 'external'>,
  date: string,
  probeOptions: ProbeOptions,
): RestoreCandidate {
  const path = join(folder, name);
  return {
    id: `${source}:${name}`,
    kind,
    date,
    path,
    name,
    ...viewFieldsOf(probeCopy(path, probeOptions)),
  };
}

export function describeExternalCandidate(
  path: string,
  probeOptions: ProbeOptions,
): RestoreCandidate {
  return {
    id: 'external',
    kind: 'external',
    date: null,
    path,
    name: basename(path),
    ...viewFieldsOf(probeCopy(path, probeOptions)),
  };
}

export function listRestoreCandidates({
  dataFolder,
  backupFolder,
  key,
  appSchemaVersion,
  maxInspectableBytes,
}: ListCandidatesOptions): RestoreCandidate[] {
  const sources = [
    ...(backupFolder === null ? [] : [{ folder: backupFolder, source: 'backup' as const }]),
    { folder: dataFolder, source: 'data' as const },
  ];
  const candidates = sources.flatMap(({ folder, source }) =>
    namesIn(folder).flatMap((name) => {
      const parsed = parseCopyName(name);
      const expectedDaily = source === 'backup';
      if (parsed === null || (parsed.kind === 'daily') !== expectedDaily) return [];
      return [
        {
          candidate: describeCandidate(folder, name, source, parsed.kind, parsed.date, {
            key,
            dataFolder,
            appSchemaVersion,
            maxInspectableBytes,
          }),
          sequence: parsed.sequence,
        },
      ];
    }),
  );
  return candidates
    .sort(
      (first, second) =>
        (second.candidate.date ?? '').localeCompare(first.candidate.date ?? '') ||
        second.sequence - first.sequence,
    )
    .map(({ candidate }) => candidate);
}
