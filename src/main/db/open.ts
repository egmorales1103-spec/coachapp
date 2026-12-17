import { dirname } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { DATABASE_BUSY_TIMEOUT_MS } from '../../shared/app-config';
import { removeSurplusCopies } from '../backup/folder';
import { FOLDER_COPIES_KEPT } from '../backup/rules';
import { logError } from '../error-log/error-log';
import {
  type DatabaseKey,
  parseDatabaseKey,
  toRawKeyPragma,
  WrongKeyOrCorruptError,
} from './database-key';
import { type Migration, MigrationError, planMigrations, runMigrations } from './migrate';
import { MIGRATIONS } from './migrations';
import { createPremigrationCopy } from './premigration-copy';

export type AppDatabase = Database.Database;

export interface OpenOptions {
  isDevelopment: boolean;
  key?: DatabaseKey;
  keyFilePath?: string;
}

export function openDatabase(
  filePath: string,
  migrations: readonly Migration[] = MIGRATIONS,
  { isDevelopment, key, keyFilePath }: OpenOptions = { isDevelopment: true },
): AppDatabase {
  const validKey = key === undefined ? undefined : parseDatabaseKey(key);
  const db = new Database(filePath, { timeout: DATABASE_BUSY_TIMEOUT_MS });
  let copySaved = false;
  let newCopyName: string | undefined;
  try {
    unlockDatabase(db, validKey);
    db.pragma('foreign_keys = ON');
    const { current, pending } = planMigrations(db, migrations);
    if (current >= 1 && pending.length > 0) {
      newCopyName = createPremigrationCopy(db, filePath, current, new Date(), {
        key: validKey,
        keyFilePath,
      });
      copySaved = true;
    }
    runMigrations(db, migrations);
    if (newCopyName !== undefined) {
      prunePremigrationCopies(dirname(filePath), newCopyName, isDevelopment);
    }
    db.pragma('journal_mode = WAL');
    return db;
  } catch (error) {
    db.close();
    if (copySaved && error instanceof MigrationError && error.kind === 'failed') {
      throw new MigrationError(
        'failed',
        `${error.message} Antes de intentarlo se guardó una copia de seguridad de tus datos en la misma carpeta.`,
        { cause: error },
      );
    }
    throw error;
  }
}

function unlockDatabase(db: AppDatabase, key: DatabaseKey | undefined): void {
  if (key !== undefined) {
    db.pragma("cipher = 'sqlcipher'");
    db.pragma('legacy = 4');
    db.pragma(toRawKeyPragma(key));
  }
  try {
    db.prepare('SELECT COUNT(*) FROM sqlite_master').pluck().get();
  } catch (error) {
    if (
      key !== undefined &&
      error instanceof Database.SqliteError &&
      error.code === 'SQLITE_NOTADB'
    ) {
      throw new WrongKeyOrCorruptError({ cause: error });
    }
    throw error;
  }
}

function prunePremigrationCopies(folder: string, newName: string, isDevelopment: boolean): void {
  try {
    removeSurplusCopies(folder, 'pre-migration', {
      keep: FOLDER_COPIES_KEPT,
      keepName: newName,
      isDevelopment,
    });
  } catch (error) {
    logError('startup', 'premigration-prune-failed', error);
  }
}

export function getSqliteVersion(db: AppDatabase): string {
  return db.prepare<[], string>('SELECT sqlite_version()').pluck().get() ?? 'desconocida';
}
