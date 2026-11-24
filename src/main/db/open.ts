import Database from 'better-sqlite3';
import { type Migration, runMigrations } from './migrate';
import { MIGRATIONS } from './migrations';

export type AppDatabase = Database.Database;

/**
 * Único lugar que abre el archivo de datos (ADR 0002): cuando llegue el
 * cifrado, el cambio de librería y la contraseña se resuelven aquí.
 */
export function openDatabase(
  filePath: string,
  migrations: readonly Migration[] = MIGRATIONS,
): AppDatabase {
  const db = new Database(filePath);
  try {
    // SQLite no revisa las claves foráneas si no se le pide en cada conexión.
    db.pragma('foreign_keys = ON');
    // Antes de WAL: si la base es de una versión futura, se rechaza sin tocarla.
    runMigrations(db, migrations);
    // WAL evita que una escritura interrumpida dañe el archivo principal.
    db.pragma('journal_mode = WAL');
    return db;
  } catch (error) {
    // Si el archivo está dañado hay que soltarlo: abierto, Windows lo bloquea
    // y no se podría reemplazar por un respaldo.
    db.close();
    throw error;
  }
}

export function getSqliteVersion(db: AppDatabase): string {
  return db.prepare<[], string>('SELECT sqlite_version()').pluck().get() ?? 'desconocida';
}
