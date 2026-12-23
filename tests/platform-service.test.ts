import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDatabase } from '../src/main/db/open';
import { createPlatform, type Platform } from '../src/main/platform/service';
import {
  type ClientSpaceStatus,
  type Invitation,
  PLATFORM_IPC,
  type PlatformStatus,
} from '../src/shared/platform/coach-ipc';
import type { ClientAccessSignal } from '../src/shared/platform/feature';
import type { Result } from '../src/shared/result';
import { ENROLLMENT_KEY, FakePlatformServer } from './support/fake-platform-server';
import {
  addClients,
  type Clients,
  clientUid,
  codeOf,
  deletionEvent,
  dietDraft,
  ENABLED,
  ManualTimers,
  NOW,
  routineDraft,
  unwrap,
  workoutEvent,
} from './support/platform-fixtures';
import { openTestDatabase } from './support/test-database';

const SIGNAL = {
  isPackaged: false,
  env: { ...ENABLED.env, COACHDESK_CLAVE_INSCRIPCION: ENROLLMENT_KEY },
};

let db: AppDatabase;
let clients: Clients;
let server: FakePlatformServer;
let timers: ManualTimers;
let platform: Platform;
let statuses: PlatformStatus[];

const start = (signal: ClientAccessSignal, send: typeof fetch = server.fetch) => {
  platform = createPlatform({
    db,
    signal,
    fetch: send,
    timers,
    now: () => new Date(NOW),
    onStatus: (status) => statuses.push(unwrap(status)),
  });
  platform.start();
};

type Channel = (typeof PLATFORM_IPC)[keyof typeof PLATFORM_IPC];

const call = async <T>(channel: Channel, input?: unknown): Promise<Result<T>> => {
  const answer = platform.channels.get(channel);
  if (!answer) throw new Error(`falta el canal ${channel}`);
  return (await answer(input)) as Result<T>;
};

beforeEach(() => {
  db = openTestDatabase();
  clients = addClients(db);
  server = new FakePlatformServer();
  timers = new ManualTimers();
  statuses = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  platform.stop();
  db.close();
});

describe('canales', () => {
  it('atiende todos los del contrato y el puente los expone', () => {
    start(SIGNAL);
    expect([...platform.channels.keys()].sort()).toEqual(Object.values(PLATFORM_IPC).sort());
    const preload = readFileSync(join('src', 'preload', 'index.ts'), 'utf8');
    for (const name of Object.keys(PLATFORM_IPC)) expect(preload).toContain(`IPC.${name}`);
  });

  it('invitar espera la subida y dice si el enlace ya sirve', async () => {
    start(SIGNAL);
    const sent = unwrap(
      await call<Invitation>(PLATFORM_IPC.platformInvite, { contactId: clients.ana }),
    );
    expect(sent.isUploaded).toBe(true);
    server.faultOf = () => 'lose-request';
    const pending = unwrap(
      await call<Invitation>(PLATFORM_IPC.platformInvite, { contactId: clients.beto }),
    );
    expect(pending.isUploaded).toBe(false);
    expect(statuses.at(-1)).toMatchObject({ outcome: 'offline', pendingUploads: 1 });
  });

  it('invitar no se queda esperando a un servidor que no responde', async () => {
    start(SIGNAL, () => new Promise(() => undefined));
    const answer = call<Invitation>(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    timers.fire(4_000);
    expect(unwrap(await answer).isUploaded).toBe(false);
  });

  it('un cambio pide sincronizar enseguida y avisa el estado al terminar', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformSync);
    expect(timers.delays()).toEqual([30_000]);
    await call(PLATFORM_IPC.programsCreate, { ...routineDraft(), contactId: clients.ana });
    await call(PLATFORM_IPC.platformPublish, { contactId: clients.ana });
    expect(timers.delays()).toEqual([0]);
    const status = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(status).toEqual({
      isEnabled: true,
      serverUrl: 'http://127.0.0.1:4310',
      coachName: 'Coach Ficticia',
      pendingUploads: 0,
      lastSyncedAt: NOW,
      outcome: 'synced',
      message: null,
      unknownAccesses: [],
      unconfirmedRemovals: [],
      deletionRequests: [],
      blockedServerChange: null,
    });
    expect(statuses).toHaveLength(2);
  });

  it('un pedido de borrado llega con el estado y se va al revocar', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    server.addEvent(clientUid(db, clients.ana), deletionEvent());
    const asked = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(asked.deletionRequests).toMatchObject([{ contactId: clients.ana }]);
    expect(
      unwrap(
        await call<ClientSpaceStatus>(PLATFORM_IPC.platformClient, { contactId: clients.ana }),
      ),
    ).toMatchObject({
      asksDeletion: true,
      deletionRequestedAt: asked.deletionRequests[0]?.requestedAt,
    });
    await call(PLATFORM_IPC.platformRevoke, { contactId: clients.ana });
    const revoked = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(revoked.deletionRequests).toEqual([]);
  });

  it('al revocar sin conexión el pedido de borrado sigue hasta la confirmación', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    server.addEvent(clientUid(db, clients.ana), deletionEvent());
    await call(PLATFORM_IPC.platformSync);
    server.faultOf = () => 'lose-request';
    await call(PLATFORM_IPC.platformRevoke, { contactId: clients.ana });
    const waiting = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(waiting.deletionRequests).toMatchObject([
      { contactId: clients.ana, isBeingRemoved: true },
    ]);
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    const invitedAgain = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(invitedAgain.deletionRequests).toHaveLength(1);
    server.faultOf = () => null;
    const confirmed = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(confirmed.deletionRequests).toEqual([]);
  });

  it('cambia el nombre del coach y rechaza uno vacío', async () => {
    start(SIGNAL);
    expect(await call(PLATFORM_IPC.platformRename, { name: ' Valeria ' })).toMatchObject({
      ok: true,
      value: { coachName: 'Valeria' },
    });
    expect(codeOf(await call(PLATFORM_IPC.platformRename, { name: '' }))).toBe('text-empty');
  });
});

describe('accesos sin dueño en la base', () => {
  const join = async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformSync);
    const uid = randomUUID();
    server.workspace.clients.set(uid, { published: null, invitations: new Map() });
    server.addEvent(uid, workoutEvent());
    return uid;
  };

  it('se muestran sin retirarlos y el coach los puede retirar aunque no haya conexión', async () => {
    const uid = await join();
    const status = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(status.unknownAccesses).toEqual([
      { uid, name: null, joinedAt: '2026-12-23T15:00:00.000Z' },
    ]);
    expect(server.workspace.clients.has(uid)).toBe(true);
    server.faultOf = () => 'lose-request';
    const retired = unwrap(
      await call<PlatformStatus>(PLATFORM_IPC.platformRemoveUnknownAccess, { uid }),
    );
    expect(retired).toMatchObject({ unknownAccesses: [], pendingUploads: 1 });
    await call(PLATFORM_IPC.platformSync);
    server.faultOf = () => null;
    const done = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(done).toMatchObject({ outcome: 'synced', unknownAccesses: [], pendingUploads: 0 });
    expect(server.workspace.clients.has(uid)).toBe(false);
  });

  it('solo retira por uid los que están en la lista', async () => {
    await join();
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    for (const uid of [randomUUID(), clientUid(db, clients.ana)]) {
      expect(codeOf(await call(PLATFORM_IPC.platformRemoveUnknownAccess, { uid }))).toBe(
        'unknown-access-not-found',
      );
    }
    expect(server.workspace.revoked.size).toBe(0);
  });
});

describe('cambio de servidor', () => {
  it('con retiros pendientes se detiene hasta que el coach lo confirme', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    await call(PLATFORM_IPC.platformRevoke, { contactId: clients.ana });
    expect(
      codeOf(await call(PLATFORM_IPC.platformChangeServer, { abandonsPendingRemovals: true })),
    ).toBe('server-change-not-needed');
    platform.stop();
    server = new FakePlatformServer();
    start({ ...SIGNAL, env: { ...SIGNAL.env, COACHDESK_SERVIDOR_URL: 'https://otro.test' } });
    const blocked = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync));
    expect(blocked).toMatchObject({
      outcome: 'rejected',
      blockedServerChange: {
        previousUrl: 'http://127.0.0.1:4310',
        pendingRemovals: 1,
        currentAccesses: 0,
      },
    });
    expect(blocked.message).toContain('Volvé a la conexión anterior');
    expect(server.log).toEqual([]);
    expect(codeOf(await call(PLATFORM_IPC.platformChangeServer, {}))).toBe(
      'server-change-unconfirmed',
    );
    const changed = unwrap(
      await call<PlatformStatus>(PLATFORM_IPC.platformChangeServer, {
        abandonsPendingRemovals: true,
      }),
    );
    expect(changed).toMatchObject({ outcome: 'synced', blockedServerChange: null });
  });

  it('también se detiene si quedarían accesos vigentes, y no por quien nunca se subió', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    platform.stop();
    server = new FakePlatformServer();
    start({ ...SIGNAL, env: { ...SIGNAL.env, COACHDESK_SERVIDOR_URL: 'https://otro.test' } });
    await call(PLATFORM_IPC.platformInvite, { contactId: clients.beto });
    const blocked = unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformStatus));
    expect(blocked).toMatchObject({
      outcome: 'rejected',
      blockedServerChange: { pendingRemovals: 0, currentAccesses: 1 },
    });
    expect(server.log).toEqual([]);
    await call(PLATFORM_IPC.platformChangeServer, { abandonsPendingRemovals: true });
    expect(server.workspace.clients.size).toBe(2);
  });

  it('sin nada en el anterior, cambia sin preguntar', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.platformSync);
    platform.stop();
    server = new FakePlatformServer();
    start({ ...SIGNAL, env: { ...SIGNAL.env, COACHDESK_SERVIDOR_URL: 'https://otro.test' } });
    expect(unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformSync)).outcome).toBe('synced');
  });
});

describe('apagado', () => {
  it.each([
    [
      'sin la variable',
      { isPackaged: false, env: { COACHDESK_CLAVE_INSCRIPCION: ENROLLMENT_KEY } },
    ],
    ['instalada', { ...SIGNAL, isPackaged: true }],
  ])('%s: sin red, sin temporizadores y todo lo de personas rechazado', async (_name, signal) => {
    const send = vi.fn<typeof fetch>();
    start(signal, send);
    platform.requestSync();
    const contact = { contactId: clients.ana };
    const template = unwrap(await call<{ id: number }>(PLATFORM_IPC.programsCreate, dietDraft()));
    const refused = await Promise.all([
      call(PLATFORM_IPC.programsAssign, { ...contact, id: template.id }),
      call(PLATFORM_IPC.programsCreate, { ...dietDraft(), ...contact }),
      call(PLATFORM_IPC.platformSync),
      call(PLATFORM_IPC.platformActivity),
      call(PLATFORM_IPC.platformClient, contact),
      call(PLATFORM_IPC.platformInvite, contact),
      call(PLATFORM_IPC.platformRevoke, contact),
      call(PLATFORM_IPC.platformPublish, contact),
      call(PLATFORM_IPC.platformShareBilling, { ...contact, isShared: true }),
      call(PLATFORM_IPC.platformResolveRequest, { uid: 'x' }),
      call(PLATFORM_IPC.platformRemoveUnknownAccess, { uid: 'x' }),
      call(PLATFORM_IPC.platformChangeServer, { abandonsPendingRemovals: true }),
    ]);
    expect(refused.map(codeOf)).toEqual(refused.map(() => 'client-access-disabled'));
    expect(unwrap(await call<PlatformStatus>(PLATFORM_IPC.platformStatus))).toMatchObject({
      isEnabled: false,
      serverUrl: null,
      outcome: 'never',
    });
    expect(send).not.toHaveBeenCalled();
    expect(timers.delays()).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) FROM client_access').pluck().get()).toBe(0);
  });
});

describe('disco lleno', () => {
  it('ningún cambio queda a medias y el error es claro', async () => {
    start(SIGNAL);
    await call(PLATFORM_IPC.programsCreate, { ...routineDraft(), contactId: clients.ana });
    await call(PLATFORM_IPC.platformPublish, { contactId: clients.ana });
    const tables = ['programs', 'client_access', 'client_invitations', 'client_revocations'];
    const contents = () => tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const before = contents();
    const prepareSql = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (/INSERT INTO (programs|client_invitations|client_revocations)/.test(sql)) {
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      }
      return prepareSql(sql);
    });
    const contact = { contactId: clients.ana };
    const results = [
      await call(PLATFORM_IPC.programsCreate, { ...dietDraft(), ...contact }),
      await call(PLATFORM_IPC.platformInvite, contact),
      await call(PLATFORM_IPC.platformRevoke, contact),
    ];
    expect(results.map(codeOf)).toEqual(results.map(() => 'platform-save-failed'));
    vi.restoreAllMocks();
    expect(contents()).toEqual(before);
  });
});
