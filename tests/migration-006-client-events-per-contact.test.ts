import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseKey } from '../src/main/db/database-key';
import { MIGRATIONS } from '../src/main/db/migrations';
import { separateEventsPerContact } from '../src/main/db/migrations/006-client-events-per-contact';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { createKeyMaterial, KEY_FILE_NAME, writeKeyFile } from '../src/main/security/key-file';
import { addClients, NOW } from './support/platform-fixtures';

const THROUGH_SIX = MIGRATIONS.slice(0, 6);
const STATEMENTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
let folder: string;
let db: AppDatabase | undefined;

const open = (migrations = THROUGH_SIX) => {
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

  describe('con la base cifrada', () => {
    let key: DatabaseKey;
    let keyFilePath: string;
    const TABLES = ['contacts', 'client_access', 'client_events', 'client_revocations'];
    const openEncrypted = (migrations = THROUGH_SIX, name = 'datos.db') => {
      db = openDatabase(join(folder, name), migrations, {
        isDevelopment: true,
        key,
        keyFilePath,
      });
      return db;
    };
    beforeEach(async () => {
      const material = await createKeyMaterial(
        { password: 'contrasena-inventada-de-prueba', recoveryCode: 'K7QD-9MXR-2HJN-P4TV-8WBC' },
        { N: 1024, r: 8, p: 1 },
      );
      key = material.key;
      keyFilePath = join(folder, KEY_FILE_NAME);
      writeKeyFile(keyFilePath, material.keyFile);
    });

    const describeDatabase = (database: AppDatabase) => ({
      version: database.pragma('user_version', { simple: true }),
      schema: database.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all(),
      rows: TABLES.map((table) => database.prepare(`SELECT * FROM ${table}`).all()),
    });

    const prepareVersionFive = () => {
      const before = openEncrypted(MIGRATIONS.slice(0, 5));
      const { ana } = addClients(before);
      before
        .prepare('INSERT INTO client_access (contact_id, uid) VALUES (?, ?)')
        .run(ana, randomUUID());
      for (let count = 0; count < 3; count += 1) insertEvent(before, randomUUID(), ana);
      before
        .prepare('INSERT INTO client_revocations (uid, contact_id, revoked_at) VALUES (?, ?, ?)')
        .run(randomUUID(), ana, NOW);
      const saved = describeDatabase(before);
      before.close();
      return saved;
    };

    const interrupted = (statement: number, interrupt: () => void) => [
      ...MIGRATIONS.slice(0, 5),
      {
        ...separateEventsPerContact,
        up: (database: AppDatabase) => {
          const exec = database.exec.bind(database);
          let count = 0;
          const spy = vi.spyOn(database, 'exec').mockImplementation((sql) => {
            count += 1;
            if (count === statement) interrupt();
            return exec(sql);
          });
          separateEventsPerContact.up(database);
          spy.mockRestore();
        },
      },
    ];

    it('conserva los datos y el archivo sigue cifrado', () => {
      const saved = prepareVersionFive();
      const migrated = describeDatabase(openEncrypted());
      expect(migrated.version).toBe(THROUGH_SIX.length);
      expect(migrated.rows).toEqual(saved.rows);
      db?.pragma('wal_checkpoint(TRUNCATE)');
      const file = readFileSync(join(folder, 'datos.db'));
      expect(file.includes('SQLite format 3')).toBe(false);
      expect(file.includes('Ana Ficticia')).toBe(false);
    });

    it.each(STATEMENTS)(
      'un fallo en la instrucción %i deja todo como estaba y se puede repetir',
      (statement) => {
        const saved = prepareVersionFive();
        const migrations = interrupted(statement, () => {
          throw new Error('corte ficticio');
        });
        expect(() => openEncrypted(migrations)).toThrow();
        const reopened = openEncrypted(MIGRATIONS.slice(0, 5));
        expect(describeDatabase(reopened)).toEqual(saved);
        reopened.close();
        expect(describeDatabase(openEncrypted()).rows).toEqual(saved.rows);
      },
    );

    it.each(STATEMENTS)(
      'si la computadora se apaga en la instrucción %i, al volver migra sin perder nada',
      (statement) => {
        const saved = prepareVersionFive();
        const crashed = join(folder, 'apagada');
        mkdirSync(crashed);
        const migrations = interrupted(statement, () => {
          for (const name of ['datos.db', 'datos.db-wal']) {
            if (existsSync(join(folder, name)))
              copyFileSync(join(folder, name), join(crashed, name));
          }
        });
        openEncrypted(migrations).close();
        expect(existsSync(join(crashed, 'datos.db'))).toBe(true);
        const previous = openEncrypted(MIGRATIONS.slice(0, 5), 'apagada/datos.db');
        expect(describeDatabase(previous)).toEqual(saved);
        previous.close();
        expect(describeDatabase(openEncrypted(THROUGH_SIX, 'apagada/datos.db')).rows).toEqual(
          saved.rows,
        );
      },
    );
  });
});
