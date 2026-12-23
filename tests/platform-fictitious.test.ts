import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppDatabase } from '../src/main/db/open';
import { openFictitiousDatabase } from '../src/main/dev/fictitious-data';
import { createPlatform, type Platform } from '../src/main/platform/service';
import { routineDaysOn } from '../src/shared/platform/programs';
import type { ClientSnapshot } from '../src/shared/platform/snapshot';
import { ENROLLMENT_KEY, FakePlatformServer } from './support/fake-platform-server';
import { ENABLED, ManualTimers } from './support/platform-fixtures';

const WEEK = Array.from({ length: 7 }, (_, day) => `2026-12-${21 + day}`);

let folder: string;
let db: AppDatabase | undefined;
let platform: Platform | undefined;

const load = (signal = ENABLED) => {
  db = openFictitiousDatabase(folder, () => '2026-12-07', signal);
  return db;
};
const count = (table: string) => db?.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
const snapshots = () =>
  db
    ?.prepare<[], string>('SELECT snapshot FROM client_access ORDER BY contact_id')
    .pluck()
    .all()
    .map((text) => JSON.parse(text) as ClientSnapshot) ?? [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-demo-'));
});

afterEach(() => {
  platform?.stop();
  platform = undefined;
  db?.close();
  db = undefined;
  rmSync(folder, { recursive: true, force: true });
});

describe('datos ficticios de la plataforma', () => {
  it('sin acceso encendido carga solo las plantillas', () => {
    load({ isPackaged: false, env: {} } as unknown as typeof ENABLED);
    expect(db?.prepare('SELECT kind, contact_id FROM programs ORDER BY id').all()).toEqual([
      ...Array(3).fill({ kind: 'routine', contact_id: null }),
      ...Array(2).fill({ kind: 'diet', contact_id: null }),
    ]);
    expect(count('client_access')).toBe(0);
  });

  it('con acceso, Gabriela y Hugo tienen contenido distinto para todos los días', () => {
    load();
    const [gabriela, hugo, karla] = snapshots();
    expect([gabriela, hugo, karla].map((snapshot) => snapshot?.clientName)).toEqual([
      'Gabriela Ficticia Núñez',
      'Hugo Ficticio Araya',
      'Karla Ficticia Brenes',
    ]);
    expect(gabriela?.coachName).toBe('Valeria Ficticia');
    expect(gabriela?.routines[0]?.name).not.toBe(hugo?.routines[0]?.name);
    expect(gabriela?.diet?.name).not.toBe(hugo?.diet?.name);
    for (const snapshot of [gabriela, hugo]) {
      expect(snapshot?.charges.length).toBeGreaterThan(0);
      for (const date of WEEK) {
        const days = snapshot?.routines.flatMap(({ body }) => routineDaysOn(body, date));
        expect(days?.length, date).toBe(1);
      }
    }
  });

  it('abrir otra vez deja el mismo contenido y sube con los códigos fijos', async () => {
    load();
    const withoutTime = () => snapshots().map((snapshot) => ({ ...snapshot, publishedAt: '' }));
    const first = withoutTime();
    db?.close();
    const second = load();
    expect(withoutTime()).toEqual(first);
    const server = new FakePlatformServer();
    platform = createPlatform({
      db: second,
      signal: {
        isPackaged: false,
        env: { ...ENABLED.env, COACHDESK_CLAVE_INSCRIPCION: ENROLLMENT_KEY },
      },
      fetch: server.fetch,
      timers: new ManualTimers(),
    });
    await platform.channels.get('platform:sync')?.(undefined);
    const clients = [...server.workspace.clients.values()];
    expect(clients.map(({ invitations }) => invitations.size)).toEqual([1, 1, 1]);
    expect(clients.every(({ published }) => published !== null)).toBe(true);
  });
});
