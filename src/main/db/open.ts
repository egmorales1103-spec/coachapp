import { dirname } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { DATABASE_BUSY_TIMEOUT_MS } from '../../shared/app-config';
import { removeSurplusCopies } from '../backup/folder';
import { FOLDER_COPIES_KEPT } from '../backup/rules';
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
}

export function openDatabase(
  filePath: string,
  migrations: readonly Migration[] = MIGRATIONS,
  { isDevelopment, key }: OpenOptions = { isDevelopment: true },
): AppDatabase {
  const validKey = key === undefined ? undefined : parseDatabaseKey(key);
  const db = new Database(filePath, { timeout: DATABASE_BUSY_TIMEOUT_MS });
  let copySaved = false;
  let newCopyName: string | undefined;
  try {
    unlockDatabase(db, validKey);
    // SQLite no revisa las claves foráneas si no se le pide en cada conexión.
    db.pragma('foreign_keys = ON');
    // Antes de WAL: si la base es de una versión futura, se rechaza sin tocarla.
    // planMigrations ya rechaza ahí una lista mala, una versión inválida o una base futura,
    // así que solo se copia lo que de verdad se va a migrar.
    const { current, pending } = planMigrations(db, migrations);
    // Versión 0 es un archivo nuevo: no hay nada que proteger.
    if (current >= 1 && pending.length > 0) {
      newCopyName = createPremigrationCopy(db, filePath, current);
      copySaved = true;
    }
    runMigrations(db, migrations);
    if (newCopyName !== undefined) {
      prunePremigrationCopies(dirname(filePath), newCopyName, isDevelopment);
    }
    // WAL evita que una escritura interrumpida dañe el archivo principal.
    db.pragma('journal_mode = WAL');
    return db;
  } catch (error) {
    // Si el archivo está dañado hay que soltarlo: abierto, Windows lo bloquea
    // y no se podría reemplazar por un respaldo.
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
  } catch {
    console.warn('No se pudieron quitar las copias antiguas previas a migrar.');
  }
}

export function getSqliteVersion(db: AppDatabase): string {
  return db.prepare<[], string>('SELECT sqlite_version()').pluck().get() ?? 'desconocida';
}
