import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { runMigrations } from '../main/db/migrate';
import { SERVER_MIGRATIONS } from './migrations';

export type ServerDatabase = Database.Database;

const BUSY_TIMEOUT_MS = 5000;

export function openServerDatabase(filePath: string): ServerDatabase {
  mkdirSync(dirname(filePath), { recursive: true });
  const db = new Database(filePath, { timeout: BUSY_TIMEOUT_MS });
  try {
    db.pragma('foreign_keys = ON');
    db.pragma('secure_delete = ON');
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    runMigrations(db, SERVER_MIGRATIONS);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
