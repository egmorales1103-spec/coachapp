import Database from 'better-sqlite3-multiple-ciphers';
import { type DatabaseKey, toRawKeyPragma } from './database-key';

export interface DatabaseFingerprint {
  integrity: unknown;
  userVersion: unknown;
  rowCounts: Record<string, number>;
}

function applyKey(db: Database.Database, key: DatabaseKey): void {
  db.pragma("cipher = 'sqlcipher'");
  db.pragma('legacy = 4');
  db.pragma(toRawKeyPragma(key));
}

const toRekeyPragma = (key: DatabaseKey): string =>
  `rekey = "x'${Buffer.from(key).toString('hex')}'"`;

export function openEncryptedReadOnly(path: string, key: DatabaseKey): Database.Database {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    applyKey(db, key);
    db.prepare('SELECT COUNT(*) FROM sqlite_master').pluck().get();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function rowCountsOf(db: Database.Database): Record<string, number> {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .pluck()
    .all() as string[];
  const rowCounts: Record<string, number> = {};
  for (const table of tables.sort()) {
    const quoted = `"${table.replaceAll('"', '""')}"`;
    rowCounts[table] = db.prepare(`SELECT COUNT(*) FROM ${quoted}`).pluck().get() as number;
  }
  return rowCounts;
}

export function fingerprintOf(db: Database.Database): DatabaseFingerprint {
  return {
    integrity: db.pragma('integrity_check', { simple: true }),
    userVersion: db.pragma('user_version', { simple: true }),
    rowCounts: rowCountsOf(db),
  };
}

export function exportToEncryptedFile(
  sourcePath: string,
  sourceKey: DatabaseKey | null,
  targetPath: string,
  targetKey: DatabaseKey,
): void {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    if (sourceKey !== null) applyKey(source, sourceKey);
    source.prepare('VACUUM INTO ?').run(targetPath);
  } finally {
    source.close();
  }
  const target = new Database(targetPath, { fileMustExist: true });
  try {
    if (sourceKey !== null) applyKey(target, sourceKey);
    target.pragma('journal_mode = DELETE');
    if (sourceKey === null) {
      target.pragma("cipher = 'sqlcipher'");
      target.pragma('legacy = 4');
    }
    target.pragma(toRekeyPragma(targetKey));
  } finally {
    target.close();
  }
}
