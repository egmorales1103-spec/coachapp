import { existsSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fixedSecurityError, SecurityError } from '../../shared/security';
import { listFileNames } from '../backup/folder';
import { writeVerifiedCopy } from '../backup/verified-copy';
import type { DatabaseKey } from '../db/database-key';
import {
  exportToEncryptedFile,
  fingerprintOf,
  openEncryptedReadOnly,
  rowCountsOf,
} from '../db/encrypted-export';
import type { Migration } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations';
import { type AppDatabase, openDatabase } from '../db/open';
import { logError } from '../error-log/error-log';
import { type DataPaths, dataPathsIn } from './startup-state';

export type EncryptionStep =
  | 'key-file-written'
  | 'unencrypted-copy-saved'
  | 'encrypting-file-created'
  | 'before-replace';

export interface EncryptionOptions {
  folder: string;
  key: DatabaseKey;
  isDevelopment: boolean;
  today: string;
  migrations?: readonly Migration[];
  freeBytesIn?: (folder: string) => number;
  afterStep?: (step: EncryptionStep) => void;
}

const SPACE_MULTIPLIER = 3;
const UNENCRYPTED_COPY_NAME =
  /^datos\.db\.sin-cifrar-(?<date>\d{4}-\d{2}-\d{2})(?:-(?<sequence>\d+))?\.bak(?:\.parcial)?$/;

const freeBytesOf = (folder: string): number => {
  const { bavail, bsize } = statfsSync(folder);
  return bavail * bsize;
};

function nextUnencryptedCopyName(names: readonly string[], date: string): string {
  const highest = names.reduce((current, name) => {
    const groups = UNENCRYPTED_COPY_NAME.exec(name)?.groups;
    return groups?.date === date ? Math.max(current, Number(groups.sequence ?? 1)) : current;
  }, 0);
  const suffix = highest === 0 ? '' : `-${highest + 1}`;
  return `datos.db.sin-cifrar-${date}${suffix}.bak`;
}

const SEEDED_TABLES = ['app_state', 'platform_settings'];

export function hasUserData(db: AppDatabase): boolean {
  return Object.entries(rowCountsOf(db)).some(
    ([table, rows]) => !SEEDED_TABLES.includes(table) && rows > 0,
  );
}

export function removeUnencryptedCopies(folder: string): void {
  const failures: unknown[] = [];
  for (const name of listFileNames(folder).filter((file) => UNENCRYPTED_COPY_NAME.test(file))) {
    try {
      rmSync(join(folder, name), { force: true });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, 'No se pudieron borrar las copias sin cifrar.');
  }
}

function removeEncryptingFiles(encryptingPath: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(`${encryptingPath}${suffix}`, { force: true });
  }
}

function discardEncryptingFiles(encryptingPath: string): void {
  try {
    removeEncryptingFiles(encryptingPath);
  } catch (error) {
    logError('security', 'encryption-failed', error);
    throw fixedSecurityError('encryption-failed');
  }
}

function databaseSizeOf(db: AppDatabase): number {
  const pages = db.pragma('page_count', { simple: true }) as number;
  const pageSize = db.pragma('page_size', { simple: true }) as number;
  return pages * pageSize;
}

function assertEncryptedCopyMatches(db: AppDatabase, paths: DataPaths, key: DatabaseKey): void {
  const expected = fingerprintOf(db);
  const encrypted = openEncryptedReadOnly(paths.encrypting, key);
  try {
    if (expected.integrity !== 'ok' || !isDeepStrictEqual(fingerprintOf(encrypted), expected)) {
      throw fixedSecurityError('encryption-failed');
    }
  } finally {
    encrypted.close();
  }
}

function assertNoPendingWrites(dataPath: string): void {
  const walPath = `${dataPath}-wal`;
  if (existsSync(walPath) && statSync(walPath).size > 0)
    throw fixedSecurityError('encryption-failed');
  rmSync(walPath, { force: true });
  rmSync(`${dataPath}-shm`, { force: true });
}

function encryptOpenDatabase(db: AppDatabase, options: EncryptionOptions): void {
  const { folder, key, today, freeBytesIn = freeBytesOf, afterStep = () => undefined } = options;
  const paths = dataPathsIn(folder);
  db.pragma('wal_checkpoint(TRUNCATE)');
  if (freeBytesIn(folder) < databaseSizeOf(db) * SPACE_MULTIPLIER) {
    throw fixedSecurityError('encryption-not-enough-space');
  }
  writeVerifiedCopy(db, join(folder, nextUnencryptedCopyName(listFileNames(folder), today)));
  afterStep('unencrypted-copy-saved');
  removeEncryptingFiles(paths.encrypting);
  exportToEncryptedFile(paths.data, null, paths.encrypting, key);
  afterStep('encrypting-file-created');
  assertEncryptedCopyMatches(db, paths, key);
  db.close();
  assertNoPendingWrites(paths.data);
  afterStep('before-replace');
  renameSync(paths.encrypting, paths.data);
}

export function encryptExistingData(options: EncryptionOptions): void {
  const { folder, isDevelopment, migrations = MIGRATIONS } = options;
  const paths = dataPathsIn(folder);
  const db = openDatabase(paths.data, migrations, { isDevelopment });
  try {
    encryptOpenDatabase(db, options);
  } catch (error) {
    logError('security', error instanceof SecurityError ? error.code : 'encryption-failed', error);
    discardEncryptingFiles(paths.encrypting);
    if (error instanceof SecurityError) throw error;
    throw fixedSecurityError('encryption-failed');
  } finally {
    if (db.open) db.close();
  }
}
