import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/main/db/migrations';
import { rememberPreviousServers } from '../src/main/db/migrations/007-previous-servers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { addClients, NOW } from './support/platform-fixtures';

const THROUGH_SIX = MIGRATIONS.slice(0, 6);
const SERVER = 'http://127.0.0.1:4310';
let folder: string;
let db: AppDatabase | undefined;

const open = (migrations = MIGRATIONS): AppDatabase => {
  db = openDatabase(join(folder, 'datos.db'), migrations);
  return db;
};

function prepareVersionSix(isEnrolled: boolean): unknown[] {
  const before = open(THROUGH_SIX);
  const { ana } = addClients(before);
  if (isEnrolled) {
    before
      .prepare("UPDATE platform_settings SET server_url = ?, server_token = 'token-ficticio'")
      .run(SERVER);
  }
  before
    .prepare('INSERT INTO client_access (contact_id, uid) VALUES (?, ?)')
    .run(ana, randomUUID());
  const insert = before.prepare(
    'INSERT INTO client_revocations (uid, contact_id, revoked_at, uploaded_at) VALUES (?, ?, ?, ?)',
  );
  insert.run(randomUUID(), ana, NOW, null);
  insert.run(randomUUID(), null, NOW, NOW);
  const saved = before.prepare('SELECT * FROM client_revocations ORDER BY id').all();
  before.close();
  return saved;
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-m7-'));
});

afterEach(() => {
  db?.close();
  db = undefined;
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 7', () => {
  it.each([
    [true, SERVER],
    [false, null],
  ])('conserva los retiros y anota su servidor (inscrita: %s)', (isEnrolled, server_url) => {
    expect(MIGRATIONS[6]).toBe(rememberPreviousServers);
    const saved = prepareVersionSix(isEnrolled);
    const migrated = open();
    expect(migrated.prepare('SELECT * FROM client_revocations ORDER BY id').all()).toEqual(
      saved.map((row) => ({ ...(row as object), server_url })),
    );
    expect(migrated.pragma('foreign_key_check')).toEqual([]);
    expect(migrated.pragma('user_version', { simple: true })).toBe(7);
    expect(readdirSync(folder).filter((name) => name.includes('.desde-v6-'))).toHaveLength(1);
  });

  it('admite el mismo acceso en dos servidores, pero una sola vez en cada uno', () => {
    const database = open();
    const uid = randomUUID();
    const insert = database.prepare(
      'INSERT INTO client_revocations (uid, revoked_at, server_url) VALUES (?, ?, ?)',
    );
    insert.run(uid, NOW, SERVER);
    insert.run(uid, NOW, 'https://otro.test');
    insert.run(uid, NOW, null);
    expect(() => insert.run(uid, NOW, SERVER)).toThrow(/UNIQUE/);
    expect(() => insert.run(uid, NOW, null)).toThrow(/UNIQUE/);
    expect(() => insert.run(randomUUID(), NOW, '')).toThrow(/CHECK/);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])(
    'un fallo en la instrucción %i deja la versión 6 como estaba',
    (statement) => {
      const saved = prepareVersionSix(true);
      const failing = {
        ...rememberPreviousServers,
        up: (database: AppDatabase) => {
          let count = 0;
          const interrupted = new Proxy(database, {
            get: (target, name) => {
              if (name !== 'exec') return Reflect.get(target, name);
              return (sql: string) => {
                count += 1;
                if (count === statement) throw new Error('corte ficticio');
                return target.exec(sql);
              };
            },
          });
          rememberPreviousServers.up(interrupted);
        },
      };
      expect(() => open([...THROUGH_SIX, failing])).toThrow();
      const reopened = open(THROUGH_SIX);
      expect(reopened.prepare('SELECT * FROM client_revocations ORDER BY id').all()).toEqual(saved);
      reopened.close();
      expect(open().pragma('user_version', { simple: true })).toBe(7);
    },
  );
});
