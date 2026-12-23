import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { voidChargeHandler } from '../src/main/charges/handlers';
import { parseDatabaseKey } from '../src/main/db/database-key';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { configureErrorLog, ERROR_LOG_FILE } from '../src/main/error-log/error-log';
import {
  inviteClientHandler,
  revokeClientHandler,
  setBillingSharedHandler,
} from '../src/main/platform/access';
import type { PlatformContext } from '../src/main/platform/context';
import { publishClientHandler } from '../src/main/platform/publication';
import { getClientSpaceHandler, resolvePlanRequestHandler } from '../src/main/platform/queries';
import { listUnknownAccesses } from '../src/main/platform/reconciliation';
import { MAX_RESPONSE_BYTES } from '../src/main/platform/server-client';
import { createPlatform, renameCoachHandler } from '../src/main/platform/service';
import { createSynchronizer, type Synchronizer } from '../src/main/platform/synchronizer';
import { PLATFORM_IPC } from '../src/shared/platform/coach-ipc';
import { ENROLLMENT_KEY, FakePlatformServer, type Fault } from './support/fake-platform-server';
import {
  addClients,
  type Clients,
  clientUid,
  codeOf,
  ENABLED,
  enabledContext,
  giveDiet,
  giveRoutine,
  ManualTimers,
  planRequestEvent,
  TODAY,
  unwrap,
  workoutEvent,
} from './support/platform-fixtures';

const KEY = parseDatabaseKey(new Uint8Array(32).fill(9));

let folder: string;
let db: AppDatabase;
let context: PlatformContext;
let clients: Clients;
let server: FakePlatformServer;
let synchronizer: Synchronizer;
let opened: AppDatabase[];

const open = (name: string): AppDatabase => {
  const database = openDatabase(join(folder, name), undefined, { isDevelopment: true, key: KEY });
  opened.push(database);
  return database;
};

const connect = (target: PlatformContext, send: typeof fetch = server.fetch): void => {
  synchronizer = createSynchronizer({
    context: target,
    enrollmentKey: ENROLLMENT_KEY,
    fetch: send,
    timers: new ManualTimers(),
  });
};

const sync = async () => {
  await synchronizer.sync();
  return synchronizer.report().outcome;
};

const share = (contactId: number, isShared: boolean) =>
  unwrap(setBillingSharedHandler(context, { contactId, isShared }));
const publish = (contactId: number) => unwrap(publishClientHandler(context, { contactId }));
const invite = (contactId: number) => unwrap(inviteClientHandler(context, { contactId }));
const revoke = (contactId: number) => unwrap(revokeClientHandler(context, { contactId }));
const spaceOf = (contactId: number) => unwrap(getClientSpaceHandler(context, { contactId }));
const eventUids = () => db.prepare('SELECT uid FROM client_events ORDER BY id').pluck().all();
const onServer = (uid: string) => server.workspace.clients.get(uid)?.published ?? null;

function prepare(contactId: number, isShared = false): string {
  giveRoutine(context, contactId);
  giveDiet(context, contactId);
  if (isShared) share(contactId, true);
  publish(contactId);
  invite(contactId);
  return clientUid(db, contactId);
}

function backUp(): void {
  db.pragma('wal_checkpoint(TRUNCATE)');
  copyFileSync(join(folder, 'datos.db'), join(folder, 'respaldo.db'));
}

function restoreBackup(): void {
  synchronizer.stop();
  db = open('respaldo.db');
  context = enabledContext(db);
  connect(context);
}

const failWith = (failing: string, fault: Fault) => {
  server.faultOf = (step) => (step === failing ? fault : null);
};

const always = (fault: Fault) => {
  server.faultOf = () => fault;
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-verificacion-'));
  opened = [];
  db = open('datos.db');
  clients = addClients(db);
  context = enabledContext(db);
  server = new FakePlatformServer();
  configureErrorLog({ folder, version: '0.0.0' });
  connect(context);
});

afterEach(() => {
  vi.restoreAllMocks();
  synchronizer.stop();
  for (const database of opened) if (database.open) database.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('respaldo viejo restaurado', () => {
  it('si el respaldo no compartía cobros, el servidor deja de mostrarlos', async () => {
    const uid = prepare(clients.ana);
    await sync();
    backUp();
    share(clients.ana, true);
    await sync();
    expect(onServer(uid)?.snapshot.charges).toHaveLength(1);
    restoreBackup();
    expect(await sync()).toBe('synced');
    expect(spaceOf(clients.ana)).toMatchObject({ sharesBilling: false, isUploaded: true });
    expect(onServer(uid)?.snapshot.charges).toEqual([]);
  });
});

describe('persona invitada después del respaldo', () => {
  it('conserva el acceso en el servidor y el coach la puede ver para decidir', async () => {
    prepare(clients.ana);
    await sync();
    backUp();
    const uid = prepare(clients.beto);
    await sync();
    restoreBackup();
    server.addEvent(uid, workoutEvent());
    expect(await sync()).toBe('synced');
    expect(listUnknownAccesses(context, synchronizer.serverClients())).toEqual([
      { uid, name: 'Beto Ficticio', joinedAt: '2026-12-23T15:00:00.000Z' },
    ]);
    expect(server.workspace.clients.has(uid)).toBe(true);
  });
});

describe('servidor recuperado de una copia vieja con el mismo token', () => {
  it('los registros nuevos con números ya usados no se pierden', async () => {
    const uid = prepare(clients.ana);
    await sync();
    const before = [workoutEvent(), workoutEvent()];
    for (const event of before) server.addEvent(uid, event);
    expect(await sync()).toBe('synced');
    const [lost, seen] = [workoutEvent(), workoutEvent()];
    server.workspace.acknowledged = 0;
    server.workspace.events = [{ sequence: 1, clientId: uid, event: lost }];
    await sync();
    await sync();
    server.workspace.events.push(
      { sequence: 2, clientId: uid, event: workoutEvent() },
      { sequence: 3, clientId: uid, event: seen },
    );
    await sync();
    await sync();
    expect(eventUids()).toContain(seen.id);
    expect(eventUids()).toContain(lost.id);
  });
});

describe('respuestas que no vienen del servidor de clientes', () => {
  it('un 404 ajeno no da por hecha una revocación', async () => {
    const uid = prepare(clients.ana);
    await sync();
    revoke(clients.ana);
    always({ status: 404, body: 'Página no encontrada' });
    await sync();
    server.faultOf = () => null;
    await sync();
    expect(server.workspace.clients.has(uid)).toBe(false);
  });

  it('un 410 ajeno no revoca a nadie', async () => {
    const uid = prepare(clients.ana);
    await sync();
    giveDiet(context, clients.ana, 'Nueva de Ana');
    publish(clients.ana);
    always({ status: 410, body: 'Sitio retirado' });
    await sync();
    server.faultOf = () => null;
    await sync();
    expect(spaceOf(clients.ana)).toMatchObject({ access: 'invited', isUploaded: true });
    expect(onServer(uid)?.snapshot.diet?.name).toBe('Nueva de Ana');
  });

  it('un 507 con una persona no frena a las demás', async () => {
    const ana = prepare(clients.ana);
    const beto = prepare(clients.beto);
    await sync();
    giveDiet(context, clients.ana, 'Nueva de Ana');
    giveDiet(context, clients.beto, 'Nueva de Beto');
    publish(clients.ana);
    publish(clients.beto);
    connect(context, (input, init) =>
      String(input).includes(`${ana}/snapshot`)
        ? Promise.resolve(new Response('{}', { status: 507 }))
        : server.fetch(input, init),
    );
    await sync();
    expect(onServer(beto)?.snapshot.diet?.name).toBe('Nueva de Beto');
  });
});

describe('revocar con problemas', () => {
  it('si no se pudieron bajar los registros, no se borran del servidor', async () => {
    const uid = prepare(clients.ana);
    await sync();
    const pending = workoutEvent();
    server.addEvent(uid, pending);
    revoke(clients.ana);
    server.faultOf = (step) => (step === 'GET events' ? { status: 200, body: '<html>' } : null);
    await sync();
    const isStillOnServer = server.workspace.clients.has(uid);
    expect(isStillOnServer || eventUids().includes(pending.id)).toBe(true);
  });

  it('cambiar de servidor no da por enviada una revocación al anterior', async () => {
    const uid = prepare(clients.ana);
    await sync();
    const previous = server;
    revoke(clients.ana);
    server = new FakePlatformServer();
    connect({ ...context, serverUrl: 'https://otro.test' });
    await sync();
    expect(previous.workspace.clients.has(uid)).toBe(true);
    const pending = db
      .prepare('SELECT COUNT(*) FROM client_revocations WHERE uploaded_at IS NULL')
      .pluck()
      .get();
    expect(pending).toBe(1);
  });

  it('el retiro queda pendiente por cliente hasta que se confirma', async () => {
    prepare(clients.ana);
    await sync();
    const pendingOf = (contactId: number) => spaceOf(contactId).hasPendingRevocation;
    always('lose-request');
    revoke(clients.ana);
    await sync();
    expect([pendingOf(clients.ana), pendingOf(clients.beto)]).toEqual([true, false]);
    invite(clients.ana);
    expect(spaceOf(clients.ana)).toMatchObject({
      access: 'invited',
      hasPendingRevocation: true,
      isInvitationUploaded: false,
    });
    server.faultOf = () => null;
    await sync();
    expect(spaceOf(clients.ana)).toMatchObject({
      hasPendingRevocation: false,
      isInvitationUploaded: true,
    });
  });

  it('un ex cliente no se publica de nuevo, pero se le puede retirar el acceso', async () => {
    const uid = prepare(clients.ana, true);
    await sync();
    db.prepare("UPDATE contacts SET stage = 'ex_cliente' WHERE id = ?").run(clients.ana);
    expect(publishClientHandler(context, { contactId: clients.ana }).ok).toBe(false);
    expect(await sync()).toBe('synced');
    expect(server.workspace.clients.has(uid)).toBe(true);
    revoke(clients.ana);
    expect(await sync()).toBe('synced');
    expect(server.workspace.clients.has(uid)).toBe(false);
  });

  it('varias veces sin internet deja solo el último acceso', async () => {
    prepare(clients.ana);
    await sync();
    always('lose-request');
    for (let round = 0; round < 3; round += 1) {
      revoke(clients.ana);
      invite(clients.ana);
      publish(clients.ana);
      expect(await sync()).toBe('offline');
    }
    server.faultOf = () => null;
    expect(await sync()).toBe('synced');
    expect([...server.workspace.clients.keys()]).toEqual([clientUid(db, clients.ana)]);
    expect(server.workspace.revoked.size).toBe(3);
  });
});

describe('estado del servidor', () => {
  it('un respaldo sin publicación deja vacío lo que el servidor mostraba', async () => {
    invite(clients.ana);
    await sync();
    backUp();
    giveRoutine(context, clients.ana);
    share(clients.ana, true);
    publish(clients.ana);
    await sync();
    const uid = clientUid(db, clients.ana);
    restoreBackup();
    expect(await sync()).toBe('synced');
    expect(onServer(uid)).toMatchObject({ revision: 2, snapshot: { routines: [], charges: [] } });
  });

  it('sin nombre del coach dice qué falta, no frena a los demás y al escribirlo se envía', async () => {
    invite(clients.ana);
    await sync();
    db.prepare("UPDATE platform_settings SET coach_name = ''").run();
    backUp();
    unwrap(renameCoachHandler(context, { name: 'Coach Ficticia' }));
    giveRoutine(context, clients.ana);
    publish(clients.ana);
    await sync();
    const uid = clientUid(db, clients.ana);
    restoreBackup();
    invite(clients.beto);
    server.faultOf = (step) => (step === 'PUT snapshot' ? { status: 500 } : null);
    expect(await sync()).toBe('rejected');
    expect(synchronizer.report().message).toContain('Escribí tu nombre');
    expect(server.workspace.clients.has(clientUid(db, clients.beto))).toBe(true);
    server.faultOf = () => null;
    unwrap(renameCoachHandler(context, { name: 'Coach Ficticia' }));
    expect(await sync()).toBe('synced');
    expect(onServer(uid)).toMatchObject({ revision: 2, snapshot: { routines: [] } });
  });

  it('si el servidor volvió atrás, recibe otra vez la invitación y la publicación', async () => {
    const uid = prepare(clients.ana);
    await sync();
    server.workspace.clients.clear();
    expect(await sync()).toBe('synced');
    expect(onServer(uid)?.revision).toBe(2);
    expect(server.workspace.clients.get(uid)?.invitations.size).toBe(1);
  });

  it('si reaparece un acceso ya retirado, lo retira de nuevo', async () => {
    const uid = prepare(clients.ana);
    await sync();
    revoke(clients.ana);
    await sync();
    server.workspace.revoked.clear();
    server.workspace.clients.set(uid, { published: null, invitations: new Map() });
    expect(await sync()).toBe('synced');
    expect(server.workspace.clients.has(uid)).toBe(false);
  });

  it('quien ingresó figura activo aunque no haya mandado nada', async () => {
    const uid = prepare(clients.ana);
    await sync();
    server.join(uid);
    await sync();
    expect(spaceOf(clients.ana).access).toBe('active');
  });

  it.each([
    ['HTML', '<html>'],
    ['otra versión', { apiVersion: 2, acknowledgedThrough: 0, clients: [] }],
    ['sin accesos', { apiVersion: 1, acknowledgedThrough: 0 }],
    ['un acceso inválido', { apiVersion: 1, acknowledgedThrough: 0, clients: [{ clientId: 'x' }] }],
  ])('un estado con %s detiene todo sin tocar la base', async (_name, body) => {
    prepare(clients.ana);
    await sync();
    revoke(clients.ana);
    const before = db.prepare('SELECT * FROM client_access').all();
    server.log.length = 0;
    server.faultOf = (step) => (step === 'GET status' ? { status: 200, body } : null);
    expect(await sync()).toBe('rejected');
    expect(server.log).toEqual(['GET status']);
    expect(db.prepare('SELECT * FROM client_access').all()).toEqual(before);
  });

  it.each([0, 999_999_999, 1_000_000_000, 1.5, '7'])(
    'un 409 con la revisión %s no se guarda',
    async (currentRevision) => {
      const uid = prepare(clients.ana);
      server.faultOf = (step) =>
        step === 'PUT snapshot' ? { status: 409, body: { currentRevision } } : null;
      expect(await sync()).toBe('rejected');
      const revision = db.prepare('SELECT revision FROM client_access WHERE uid = ?').pluck();
      expect(revision.get(uid)).toBe(1);
    },
  );
});

describe('retirar con registros pendientes', () => {
  it('si llegan mientras se retira, los baja y repite', async () => {
    const uid = prepare(clients.ana);
    await sync();
    revoke(clients.ana);
    const late = workoutEvent();
    server.onStep = (step) => {
      if (step !== 'GET events') return;
      server.onStep = () => undefined;
      server.addEvent(uid, late);
    };
    server.log.length = 0;
    expect(await sync()).toBe('synced');
    expect(server.log.filter((step) => step === 'DELETE access')).toHaveLength(2);
    expect(eventUids()).toEqual([late.id]);
    expect(server.workspace.clients.has(uid)).toBe(false);
  });

  it('no insiste para siempre', async () => {
    prepare(clients.ana);
    await sync();
    revoke(clients.ana);
    server.log.length = 0;
    server.faultOf = (step) =>
      step === 'DELETE access'
        ? { status: 409, body: { error: { code: 'events-pending' }, pendingThrough: 9 } }
        : null;
    expect(await sync()).toBe('rejected');
    expect(server.log.filter((step) => step === 'DELETE access')).toHaveLength(3);
  });

  it.each([
    ['vacía', {}],
    ['de otra persona', { clientId: 'otra', removed: true }],
  ])('una respuesta %s no da el retiro por hecho', async (_name, body) => {
    const uid = prepare(clients.ana);
    await sync();
    revoke(clients.ana);
    failWith('DELETE access', { status: 200, body });
    expect(await sync()).toBe('rejected');
    server.faultOf = () => null;
    expect(await sync()).toBe('synced');
    expect(server.workspace.clients.has(uid)).toBe(false);
  });
});

describe('registros con el mismo identificador', () => {
  it('de dos personas se guardan los dos y cada solicitud se resuelve aparte', async () => {
    const ana = prepare(clients.ana);
    const beto = prepare(clients.beto);
    await sync();
    const event = planRequestEvent();
    server.addEvent(ana, event);
    server.addEvent(beto, event);
    server.addEvent(beto, event);
    expect(await sync()).toBe('synced');
    expect(eventUids()).toEqual([event.id, event.id]);
    const uid = event.id;
    expect(codeOf(resolvePlanRequestHandler(context, { uid }))).toBe('plan-request-ambiguous');
    unwrap(resolvePlanRequestHandler(context, { uid, contactId: clients.beto }));
    expect(spaceOf(clients.ana).planRequests[0]?.resolvedAt).toBeNull();
    expect(spaceOf(clients.beto).planRequests[0]?.resolvedAt).not.toBeNull();
  });
});

describe('respuesta enorme y reposo', () => {
  it('corta la lectura sin esperar el final', async () => {
    prepare(clients.ana);
    let sent = 0;
    let isCancelled = false;
    const chunk = new Uint8Array(500_000);
    connect(context, async () => {
      const endless = new ReadableStream<Uint8Array>({
        pull: (controller) => {
          sent += chunk.byteLength;
          controller.enqueue(chunk);
        },
        cancel: () => {
          isCancelled = true;
        },
      });
      return new Response(endless);
    });
    expect(await sync()).toBe('rejected');
    expect(sent).toBeLessThanOrEqual(MAX_RESPONSE_BYTES + 3 * chunk.byteLength);
    expect(isCancelled).toBe(true);
  });

  it('sin cambios no vuelve a calcular los cobros, y con un cambio sí', async () => {
    const uid = prepare(clients.ana, true);
    await sync();
    await sync();
    const read = vi.spyOn(db, 'prepare');
    const readsCharges = () => read.mock.calls.some(([sql]) => /FROM charges/.test(sql));
    await sync();
    expect(readsCharges()).toBe(false);
    const chargeId = onServer(uid)?.snapshot.charges[0]?.id;
    unwrap(voidChargeHandler(db, { chargeId, reason: 'Motivo' }, () => TODAY));
    await sync();
    expect(readsCharges()).toBe(true);
    expect(onServer(uid)?.snapshot.charges).toEqual([]);
  });
});

describe('servidor que perdió su base', () => {
  it('después de inscribirse otra vez no dice que el cliente sigue activo', async () => {
    const uid = prepare(clients.ana);
    await sync();
    server.addEvent(uid, workoutEvent());
    await sync();
    expect(spaceOf(clients.ana).access).toBe('active');
    server.forgetTokens();
    expect(await sync()).toBe('synced');
    expect(spaceOf(clients.ana).access).not.toBe('active');
  });

  it('recibe los registros nuevos aunque empiecen otra vez en uno', async () => {
    const uid = prepare(clients.ana);
    await sync();
    for (let count = 0; count < 5; count += 1) server.addEvent(uid, workoutEvent());
    await sync();
    server.forgetTokens();
    await sync();
    const fresh = workoutEvent();
    server.workspace.events.push({ sequence: 1, clientId: uid, event: fresh });
    expect(await sync()).toBe('synced');
    expect(eventUids()).toHaveLength(6);
    expect(eventUids()).toContain(fresh.id);
  });
});

describe('cobros publicados', () => {
  it('dejar de compartir los retira y un anulado también', async () => {
    const uid = prepare(clients.ana, true);
    await sync();
    const charge = onServer(uid)?.snapshot.charges[0];
    unwrap(voidChargeHandler(db, { chargeId: charge?.id, reason: 'Motivo privado' }, () => TODAY));
    await sync();
    expect(onServer(uid)?.snapshot.charges).toEqual([]);
    expect(onServer(uid)?.snapshot.memberships).toHaveLength(1);
    share(clients.ana, false);
    await sync();
    expect(onServer(uid)?.snapshot.memberships).toEqual([]);
    expect(JSON.stringify(onServer(uid))).not.toContain('Motivo privado');
  });

  it('dejar de compartir durante la subida termina retirándolos', async () => {
    const uid = prepare(clients.ana, true);
    server.onStep = (step) => {
      if (step !== 'PUT snapshot') return;
      server.onStep = () => undefined;
      share(clients.ana, false);
      synchronizer.request();
    };
    expect(await sync()).toBe('synced');
    expect(onServer(uid)).toMatchObject({ revision: 2, snapshot: { charges: [] } });
  });
});

describe('entradas hostiles y secretos', () => {
  const HOSTILE: unknown[] = [
    undefined,
    null,
    'x',
    [],
    { contactId: '1', id: '1', uid: "' OR 1=1 --", kind: '__proto__' },
    { contactId: -1, id: 1.5, uid: {}, kind: ['routine'] },
    { contactId: Number.NaN, id: Number.MAX_VALUE, uid: 'x'.repeat(100_000), kind: 'diet; DROP' },
    Object.create({ contactId: 1, id: 1, kind: 'routine', name: 'Heredado' }),
  ];

  it('cada canal con datos los rechaza sin lanzar ni guardar', async () => {
    const platform = createPlatform({
      db,
      signal: ENABLED,
      fetch: server.fetch,
      timers: new ManualTimers(),
    });
    const withoutInput = new Set<string>([
      PLATFORM_IPC.platformStatus,
      PLATFORM_IPC.platformSync,
      PLATFORM_IPC.platformActivity,
    ]);
    const changesBefore = db.prepare('SELECT total_changes()').pluck().get();
    for (const [channel, answer] of platform.channels) {
      if (withoutInput.has(channel)) continue;
      for (const input of HOSTILE) {
        const result = await answer(input);
        expect(result.ok, `${channel} ${JSON.stringify(input)?.slice(0, 80)}`).toBe(false);
      }
    }
    platform.stop();
    expect(db.prepare('SELECT total_changes()').pluck().get()).toBe(changesBefore);
  });

  it('ni el token, ni el código, ni la clave llegan al registro o al estado', async () => {
    prepare(clients.ana);
    const { code } = invite(clients.ana);
    await sync();
    const token = String(db.prepare('SELECT server_token FROM platform_settings').pluck().get());
    for (const status of [400, 401, 404, 409, 410, 500]) {
      always({ status, body: { error: { code: token }, eco: code } });
      await sync();
    }
    const visible = [
      readFileSync(join(folder, ERROR_LOG_FILE), 'utf8'),
      JSON.stringify(synchronizer.report()),
      JSON.stringify(unwrap(getClientSpaceHandler(context, { contactId: clients.ana }))),
    ].join('\n');
    for (const secret of [token, code, ENROLLMENT_KEY]) {
      expect(visible).not.toContain(secret);
    }
  });
});
