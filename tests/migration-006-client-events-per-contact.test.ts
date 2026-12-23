import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/main/db/migrations';
import { separateEventsPerContact } from '../src/main/db/migrations/006-client-events-per-contact';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { addClients, NOW } from './support/platform-fixtures';

let folder: string;
let db: AppDatabase | undefined;

const open = (migrations = MIGRATIONS) => {
  db = openDatabase(join(folder, 'datos.db'), migrations);
  return db;
};

const insertEvent = (database: AppDatabase, uid: string, contactId: number) =>
  database
    .prepare(
      "INSERT INTO client_events (uid, contact_id, type, happened_on, body, received_at) VALUES (?, ?, 'plan-request', '2026-12-23', '{}', ?)",
    )
    .run(uid, contactId, NOW);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-m6-'));
});

afterEach(() => {
  db?.close();
  db = undefined;
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 6', () => {
  it('conserva registros y retiros, y separa los identificadores por contacto', () => {
    expect(MIGRATIONS[5]).toBe(separateEventsPerContact);
    const before = open(MIGRATIONS.slice(0, 5));
    const { ana, beto } = addClients(before);
    for (const id of [ana, beto]) {
      before
        .prepare('INSERT INTO client_access (contact_id, uid) VALUES (?, ?)')
        .run(id, randomUUID());
    }
    const uid = randomUUID();
    insertEvent(before, uid, ana);
    expect(() => insertEvent(before, uid, beto)).toThrow(/UNIQUE/);
    before
      .prepare('INSERT INTO client_revocations (uid, contact_id, revoked_at) VALUES (?, ?, ?)')
      .run(randomUUID(), ana, NOW);
    const contents = (database: AppDatabase) =>
      ['client_events', 'client_revocations', 'client_access'].map((table) =>
        database.prepare(`SELECT * FROM ${table}`).all(),
      );
    const saved = contents(before);
    before.close();
    const migrated = open();
    expect(contents(migrated)).toEqual(saved);
    expect(migrated.pragma('foreign_key_check')).toEqual([]);
    insertEvent(migrated, uid, beto);
    expect(() => insertEvent(migrated, uid, beto)).toThrow(/UNIQUE/);
    expect(() => insertEvent(migrated, randomUUID(), 999)).toThrow(/FOREIGN KEY/);
    migrated
      .prepare('INSERT INTO client_revocations (uid, revoked_at) VALUES (?, ?)')
      .run(randomUUID(), NOW);
  });
});
