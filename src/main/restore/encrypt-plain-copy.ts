import { isDeepStrictEqual } from 'node:util';
import Database from 'better-sqlite3-multiple-ciphers';
import { type DatabaseKey, toRawKeyPragma } from '../db/database-key';
import { rowCountsOf } from '../db/encrypted-export';
import { openCopyImage } from './inspect';

interface SchemaObject {
  type: string;
  name: string;
  sql: string;
}

const quoted = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`;

function schemaOf(source: Database.Database): SchemaObject[] {
  return source
    .prepare<[], SchemaObject>(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'",
    )
    .all();
}

function copyRows(source: Database.Database, target: Database.Database, table: string): void {
  const reading = source.prepare(`SELECT * FROM ${quoted(table)}`);
  const columns = reading.columns().map((column) => quoted(column.name));
  const placeholders = columns.map(() => '?').join(', ');
  const writing = target.prepare(
    `INSERT INTO ${quoted(table)} (${columns.join(', ')}) VALUES (${placeholders})`,
  );
  for (const row of reading.safeIntegers(true).raw(true).iterate()) {
    writing.run(...(row as unknown[]));
  }
}

function hasSequenceTable(database: Database.Database): boolean {
  return (
    database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").get() !==
    undefined
  );
}

function copyContents(source: Database.Database, target: Database.Database): void {
  const objects = schemaOf(source);
  const tables = objects.filter((object) => object.type === 'table');
  for (const table of tables) target.exec(table.sql);
  for (const table of tables) copyRows(source, target, table.name);
  if (hasSequenceTable(source)) {
    target.exec('DELETE FROM sqlite_sequence');
    copyRows(source, target, 'sqlite_sequence');
  }
  for (const object of objects) if (object.type !== 'table') target.exec(object.sql);
  const userVersion = Number(source.pragma('user_version', { simple: true }));
  target.pragma(`user_version = ${userVersion}`);
}

export function encryptPlainCopy(copyPath: string, targetPath: string, key: DatabaseKey): void {
  const source = openCopyImage(copyPath);
  let target: Database.Database | undefined;
  try {
    source.pragma('temp_store = MEMORY');
    target = new Database(targetPath);
    target.pragma("cipher = 'sqlcipher'");
    target.pragma('legacy = 4');
    target.pragma(toRawKeyPragma(key));
    target.pragma('temp_store = MEMORY');
    target.pragma('foreign_keys = OFF');
    target.transaction(copyContents)(source, target);
    if (!isDeepStrictEqual(rowCountsOf(target), rowCountsOf(source))) {
      throw new Error('La copia cifrada no coincide con la original');
    }
  } finally {
    target?.close();
    source.close();
  }
}
