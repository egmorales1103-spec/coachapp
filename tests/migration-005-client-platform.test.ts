import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/main/db/migrations';
import { addClientPlatform } from '../src/main/db/migrations/005-client-platform';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { loadFictitiousData } from '../src/main/dev/fictitious-data';

const NOW = '2026-12-23T12:00:00.000Z';
const TABLES = ['contacts', 'plans', 'memberships', 'charges', 'charge_events', 'follow_ups'];
let folder: string;
let db: AppDatabase | undefined;

const open = (migrations = MIGRATIONS) => {
  db = openDatabase(join(folder, 'datos.db'), migrations);
  return db;
};

const contentsOf = (database: AppDatabase) =>
  TABLES.map((table) => database.prepare(`SELECT * FROM ${table}`).all());

const insertProgram = (database: AppDatabase, changes: Record<string, unknown> = {}) =>
  database
    .prepare(
      `INSERT INTO programs (uid, kind, name, body, contact_id, created_at, updated_at)
       VALUES (@uid, @kind, @name, @body, @contact, @at, @at)`,
    )
    .run({
      uid: randomUUID(),
      kind: 'routine',
      name: 'Fuerza ficticia',
      body: '{"days":[]}',
      contact: null,
      at: NOW,
      ...changes,
    });

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-m5-'));
});

afterEach(() => {
  db?.close();
  db = undefined;
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 5', () => {
  it('conserva los datos de la versión 4 y deja una copia previa', () => {
    expect(MIGRATIONS[4]).toBe(addClientPlatform);
    const before = open(MIGRATIONS.slice(0, 4));
    loadFictitiousData(before, () => '2026-12-23');
    const contents = contentsOf(before);
    before.close();
    const migrated = open();
    expect(migrated.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(contentsOf(migrated)).toEqual(contents);
    expect(migrated.pragma('foreign_key_check')).toEqual([]);
    expect(readdirSync(folder).some((name) => name.startsWith('datos.db.desde-v4-'))).toBe(true);
  });

  it('no siembra filas, porque el arranque cifrado cuenta filas para saber si hay datos', () => {
    const database = open();
    for (const table of [
      'programs',
      'client_access',
      'client_revocations',
      'client_invitations',
      'client_events',
      'platform_settings',
    ]) {
      expect(database.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), table).toBe(0);
    }
  });

  it.each([
    ['un tipo desconocido', { kind: 'medical' }],
    ['un cuerpo que no es JSON', { body: 'hola' }],
    ['un nombre vacío', { name: '   ' }],
    ['un contacto que no existe', { contact: 999 }],
    ['una fecha inventada', { at: 'ayer' }],
    ['una fecha sin hora', { at: '2026-12-23' }],
    ['un 30 de febrero', { at: '2026-02-30T00:00:00.000Z' }],
  ])('rechaza un programa con %s', (_name, changes) => {
    const database = open();
    expect(() => insertProgram(database, changes)).toThrow(/constraint/i);
  });

  it('no acepta dos veces el mismo programa ni el mismo registro', () => {
    const database = open();
    const uid = randomUUID();
    insertProgram(database, { uid });
    expect(() => insertProgram(database, { uid })).toThrow(/UNIQUE/);
  });
});
