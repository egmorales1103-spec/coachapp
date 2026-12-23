import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { payChargeHandler } from '../src/main/charges/handlers';
import { parseDatabaseKey } from '../src/main/db/database-key';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { configureErrorLog, ERROR_LOG_FILE } from '../src/main/error-log/error-log';
import {
  inviteClientHandler,
  revokeClientHandler,
  setBillingSharedHandler,
} from '../src/main/platform/access';
import type { PlatformContext } from '../src/main/platform/context';
import { updateProgramHandler } from '../src/main/platform/programs';
import { publishClientHandler } from '../src/main/platform/publication';
import { getClientSpaceHandler } from '../src/main/platform/queries';
import { REQUEST_TIMEOUT_MS } from '../src/main/platform/server-client';
import {
  createSynchronizer,
  LONGEST_RETRY_MS,
  SYNC_INTERVAL_MS,
  type Synchronizer,
} from '../src/main/platform/synchronizer';
import { EVENTS_PAGE_SIZE } from '../src/shared/platform/api';
import { EVENT_LIMITS } from '../src/shared/platform/client-events';
import { PROGRAM_LIMITS } from '../src/shared/platform/programs';
import { ENROLLMENT_KEY, FakePlatformServer, type Fault } from './support/fake-platform-server';
import {
  addClients,
  type Clients,
  clientUid,
  deletionEvent,
  enabledContext,
  giveDiet,
  giveRoutine,
  ManualTimers,
  planRequestEvent,
  routineDraft,
  TODAY,
  unwrap,
  workoutEvent,
} from './support/platform-fixtures';

const KEY = parseDatabaseKey(new Uint8Array(32).fill(7));

let folder: string;
let db: AppDatabase;
let context: PlatformContext;
let clients: Clients;
let server: FakePlatformServer;
let timers: ManualTimers;
let synchronizer: Synchronizer;
let httpServer: Server | null;
let opened: AppDatabase[];

const open = (name = 'datos.db') => {
  const database = openDatabase(join(folder, name), undefined, { isDevelopment: true, key: KEY });
  opened.push(database);
  return database;
};

const synchronizerFor = (
  target: PlatformContext,
  options: Partial<Parameters<typeof createSynchronizer>[0]> = {},
) => {
  synchronizer = createSynchronizer({
    context: target,
    enrollmentKey: ENROLLMENT_KEY,
    fetch: server.fetch,
    timers,
    ...options,
  });
  return synchronizer;
};

const restart = () => {
  synchronizer.stop();
  timers = new ManualTimers();
  synchronizerFor(context);
};

const sync = async () => {
  await synchronizer.sync();
  return synchronizer.report().outcome;
};

const publish = (contactId: number) => unwrap(publishClientHandler(context, { contactId }));
const invite = (contactId: number) => unwrap(inviteClientHandler(context, { contactId }));
const revoke = (contactId: number) => unwrap(revokeClientHandler(context, { contactId }));
const spaceOf = (contactId: number) => unwrap(getClientSpaceHandler(context, { contactId }));
const eventUids = () => db.prepare('SELECT uid FROM client_events ORDER BY id').pluck().all();
const cursor = () => db.prepare('SELECT events_cursor FROM platform_settings').pluck().get();
const publishedOnServer = (contactId: number) =>
  server.workspace.clients.get(clientUid(db, contactId))?.published ?? null;

function prepare(contactId: number): void {
  giveRoutine(context, contactId);
  giveDiet(context, contactId);
  unwrap(setBillingSharedHandler(context, { contactId, isShared: true }));
  publish(contactId);
  invite(contactId);
}

const failOnce = (step: string, fault: Fault) => {
  let isPending = true;
  server.faultOf = (current) => {
    if (!isPending || current !== step) return null;
    isPending = false;
    return fault;
  };
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-sync-'));
  opened = [];
  db = open();
  clients = addClients(db);
  context = enabledContext(db);
  server = new FakePlatformServer();
  timers = new ManualTimers();
  httpServer = null;
  configureErrorLog({ folder, version: '0.0.0' });
  synchronizerFor(context);
});

afterEach(async () => {
  vi.restoreAllMocks();
  synchronizer.stop();
  if (httpServer) {
    httpServer.closeAllConnections();
    await new Promise((resolve) => httpServer?.close(resolve));
  }
  for (const database of opened) if (database.open) database.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('recorrido normal', () => {
  it('inscribe, sube invitación y publicación y repetir no vuelve a subir', async () => {
    prepare(clients.ana);
    expect(await sync()).toBe('synced');
    expect(server.log).toEqual([
      'POST enroll',
      'GET status',
      'GET events',
      'PUT invitation',
      'PUT snapshot',
    ]);
    expect(spaceOf(clients.ana)).toMatchObject({ isUploaded: true, access: 'invited' });
    server.log.length = 0;
    expect(await sync()).toBe('synced');
    expect(server.log).toEqual(['GET status', 'GET events']);
  });

  it('baja por páginas y en orden, guarda y recién después acusa', async () => {
    prepare(clients.ana);
    prepare(clients.beto);
    await sync();
    const events = [workoutEvent(), planRequestEvent(), workoutEvent(), deletionEvent()];
    const [uidA, uidB] = [clientUid(db, clients.ana), clientUid(db, clients.beto)];
    events.forEach((event, index) => {
      server.addEvent(index === 1 ? uidB : uidA, event);
    });
    const savedAtAck: unknown[] = [];
    server.onStep = (step) => {
      if (step === 'POST events/ack') savedAtAck.push(eventUids().length);
    };
    server.log.length = 0;
    expect(await sync()).toBe('synced');
    expect(server.log).toEqual([
      'GET status',
      'GET events',
      'POST events/ack',
      'GET events',
      'POST events/ack',
    ]);
    expect(savedAtAck).toEqual([2, 4]);
    expect(eventUids()).toEqual(events.map(({ id }) => id));
    expect(server.workspace.acknowledged).toBe(4);
    expect(spaceOf(clients.ana)).toMatchObject({ access: 'active', asksDeletion: true });
    expect(spaceOf(clients.ana).planRequests).toEqual([]);
    expect(spaceOf(clients.beto).planRequests).toHaveLength(1);
    expect(spaceOf(clients.beto).workouts).toEqual([]);
  });

  it('baja todo aunque las páginas vengan cortas por el peso de los registros', async () => {
    prepare(clients.ana);
    await sync();
    const name = '\u{1F4AA}'.repeat(PROGRAM_LIMITS.name);
    const sets = Array.from({ length: EVENT_LIMITS.setsPerWorkout }, () => ({
      entryId: randomUUID(),
      exerciseId: 'press-hombros-mancuernas',
      setNumber: PROGRAM_LIMITS.sets,
      reps: EVENT_LIMITS.reps,
      loadGrams: EVENT_LIMITS.loadGrams,
      doneAt: '2026-12-23T16:30:00.000Z',
    }));
    const events = Array.from({ length: EVENTS_PAGE_SIZE + 20 }, () =>
      workoutEvent({ routineName: name, dayName: name, plannedSets: 300, sets }),
    );
    for (const event of events) server.addEvent(clientUid(db, clients.ana), event);
    server.pageSize = EVENTS_PAGE_SIZE;
    server.log.length = 0;
    expect(await sync()).toBe('synced');
    const pages = server.log.filter((step) => step === 'GET events').length;
    expect(pages).toBeGreaterThan(2);
    expect(eventUids()).toEqual(events.map(({ id }) => id));
    expect(server.workspace.acknowledged).toBe(events.length);
  });

  it('un cobro pagado llega solo; el borrador de la rutina no', async () => {
    prepare(clients.ana);
    await sync();
    const [routine] = spaceOf(clients.ana).routines;
    unwrap(updateProgramHandler(context, { ...routineDraft('Borrador'), id: routine?.id }));
    const chargeId = publishedOnServer(clients.ana)?.snapshot.charges[0]?.id;
    unwrap(payChargeHandler(db, { chargeId, paidOn: TODAY }, () => TODAY));
    await sync();
    const published = publishedOnServer(clients.ana);
    expect(published?.snapshot.charges[0]?.paidOn).toBe(TODAY);
    expect(published?.snapshot.routines[0]?.name).toBe('Fuerza ficticia');
  });

  it('nada de lo subido lleva teléfono, notas, etapa ni datos de otra persona', async () => {
    prepare(clients.ana);
    prepare(clients.beto);
    await sync();
    const names = new Map([
      [clientUid(db, clients.ana), 'Beto'],
      [clientUid(db, clients.beto), 'Ana'],
    ]);
    expect(server.uploads).toHaveLength(2);
    for (const { clientId, body } of server.uploads) {
      const foreign = names.get(clientId) ?? 'desconocido';
      const otherUid = [...names.keys()].find((uid) => uid !== clientId) ?? 'desconocido';
      for (const secret of ['1000002', 'Nota privada', 'instagram', 'stage', foreign, otherUid]) {
        expect(body).not.toContain(secret);
      }
    }
  });
});

const STEPS = [
  'POST enroll',
  'GET status',
  'GET events',
  'POST events/ack',
  'DELETE access',
  'PUT invitation',
  'PUT snapshot',
];
const CUTS: Fault[] = ['lose-request', 'lose-response', { status: 503 }];
const EVERY_CUT = STEPS.flatMap((step) =>
  CUTS.map((cut) => [step, typeof cut === 'string' ? cut : 'error 503', cut] as const),
);

describe('cortes', () => {
  async function prepareEveryStep(): Promise<{ oldUid: string; eventId: string }> {
    prepare(clients.beto);
    await sync();
    const oldUid = clientUid(db, clients.beto);
    const event = workoutEvent();
    server.addEvent(oldUid, event);
    revoke(clients.beto);
    prepare(clients.ana);
    return { oldUid, eventId: event.id };
  }

  const expectComplete = ({ oldUid, eventId }: { oldUid: string; eventId: string }) => {
    expect(eventUids()).toEqual([eventId]);
    expect(server.workspace.acknowledged).toBe(1);
    expect(server.workspace.revoked.has(oldUid)).toBe(true);
    expect(server.workspace.clients.has(oldUid)).toBe(false);
    const client = server.workspace.clients.get(clientUid(db, clients.ana));
    expect(client?.published?.snapshot.clientName).toBe('Ana Ficticia');
    expect(client?.invitations.size).toBe(1);
    expect(spaceOf(clients.ana).isUploaded).toBe(true);
    expect(spaceOf(clients.beto).workouts).toHaveLength(1);
  };

  it.each(EVERY_CUT)(
    'en %s con %s: avisa y el reintento completa todo una sola vez',
    async (step, _name, cut) => {
      const expected = await prepareEveryStep();
      const interrupted = typeof cut === 'string' ? 'offline' : 'rejected';
      if (step === 'POST enroll') {
        db.exec(`UPDATE platform_settings SET server_url = NULL, server_token = NULL, connection_id = NULL;
          UPDATE client_revocations SET connection_id = NULL;
          DELETE FROM possible_accesses;
          DELETE FROM server_connections;`);
      }
      if (step === 'POST enroll') {
        failOnce(step, cut);
        expect(await sync()).toBe(interrupted);
        expect(await sync()).toBe('synced');
        expect(spaceOf(clients.ana).isUploaded).toBe(true);
        expect(server.workspace.revoked.has(expected.oldUid)).toBe(true);
        return;
      }
      failOnce(step, cut);
      expect(await sync()).toBe(interrupted);
      expect(await sync()).toBe('synced');
      expectComplete(expected);
    },
  );

  it('cerrar la app entre guardar y acusar: al volver acusa sin duplicar', async () => {
    const expected = await prepareEveryStep();
    failOnce('POST events/ack', 'lose-request');
    await sync();
    expect(eventUids()).toHaveLength(1);
    expect(server.workspace.acknowledged).toBe(0);
    restart();
    expect(await sync()).toBe('synced');
    expectComplete(expected);
  });

  it('si el disco se llena al guardar, no avanza, no acusa y no revoca', async () => {
    const expected = await prepareEveryStep();
    const prepareSql = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (sql.includes('SET events_cursor')) {
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      }
      return prepareSql(sql);
    });
    expect(await sync()).toBe('rejected');
    expect(synchronizer.report().message).toContain('disco');
    vi.restoreAllMocks();
    expect(eventUids()).toEqual([]);
    expect(cursor()).toBe(0);
    expect(server.workspace.acknowledged).toBe(0);
    expect(server.workspace.revoked.size).toBe(0);
    expect(await sync()).toBe('synced');
    expectComplete(expected);
  });

  it('una petición que no responde se corta a los 10 segundos', async () => {
    prepare(clients.ana);
    synchronizerFor(context, {
      fetch: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('abortada')));
        }),
    });
    const running = synchronizer.sync();
    timers.fire(REQUEST_TIMEOUT_MS);
    await running;
    expect(synchronizer.report()).toMatchObject({ outcome: 'offline' });
    expect(spaceOf(clients.ana).isUploaded).toBe(false);
  });

  it('un respuesta que no es del servidor no cuenta como enviada', async () => {
    prepare(clients.ana);
    synchronizerFor(context, { fetch: async () => new Response('<html>portal</html>') });
    expect(await sync()).toBe('rejected');
    expect(spaceOf(clients.ana).isUploaded).toBe(false);
  });
});

describe('registros no confiables', () => {
  it('uno inválido, uno de un desconocido y uno repetido no traban la cola', async () => {
    prepare(clients.ana);
    await sync();
    const uid = clientUid(db, clients.ana);
    const good = workoutEvent();
    server.addEvent(uid, { type: 'workout', id: 'x', routineName: 'Dato privado' });
    server.addEvent(randomUUID(), workoutEvent());
    server.addEvent(uid, good);
    server.addEvent(uid, good);
    server.addEvent(uid, { ...planRequestEvent(), id: 7 });
    server.addEvent(uid, planRequestEvent({ requestedAt: '0000-01-01T00:00:00.000Z' }));
    expect(await sync()).toBe('synced');
    expect(eventUids()).toContain(good.id);
    expect(cursor()).toBe(6);
    expect(server.workspace.acknowledged).toBe(6);
    expect(readFileSync(join(folder, ERROR_LOG_FILE), 'utf8')).not.toContain('Dato privado');
    expect(spaceOf(clients.ana).workouts).toHaveLength(1);
  });

  it('una página sin números útiles no gira para siempre', async () => {
    const page = { events: [null, { sequence: 'uno' }], hasMore: true };
    server.faultOf = (step) => (step === 'GET events' ? { status: 200, body: page } : null);
    prepare(clients.ana);
    expect(await sync()).toBe('synced');
    expect(server.log.filter((step) => step === 'GET events')).toHaveLength(1);
  });
});

describe('revocar e invitar de nuevo', () => {
  it('sin internet, la revocación sale antes que lo nuevo y conserva el historial', async () => {
    prepare(clients.ana);
    await sync();
    const oldUid = clientUid(db, clients.ana);
    const late = workoutEvent();
    server.addEvent(oldUid, late);
    server.faultOf = () => 'lose-request';
    revoke(clients.ana);
    invite(clients.ana);
    publish(clients.ana);
    expect(await sync()).toBe('offline');
    server.faultOf = () => null;
    server.log.length = 0;
    expect(await sync()).toBe('synced');
    expect(server.log).toEqual([
      'GET status',
      'GET events',
      'POST events/ack',
      'DELETE access',
      'PUT invitation',
      'PUT snapshot',
    ]);
    const newUid = clientUid(db, clients.ana);
    expect([...server.workspace.clients.keys()]).toEqual([newUid]);
    expect(spaceOf(clients.ana)).toMatchObject({ access: 'invited', isUploaded: true });
    expect(spaceOf(clients.ana).workouts.map(({ uid }) => uid)).toEqual([late.id]);
  });

  it('revocar mientras se publica no revienta y termina borrado en el servidor', async () => {
    prepare(clients.ana);
    const oldUid = clientUid(db, clients.ana);
    server.onStep = (step) => {
      if (step !== 'PUT snapshot' || server.workspace.revoked.size > 0) return;
      server.onStep = () => undefined;
      revoke(clients.ana);
      invite(clients.ana);
      synchronizer.request();
    };
    expect(await sync()).toBe('synced');
    expect(server.workspace.revoked.has(oldUid)).toBe(true);
    expect(server.workspace.clients.has(oldUid)).toBe(false);
    expect(spaceOf(clients.ana)).toMatchObject({ access: 'invited', publishedAt: null });
  });

  it('410: marca el acceso como revocado y no vuelve a publicar', async () => {
    prepare(clients.ana);
    await sync();
    server.workspace.revoked.add(clientUid(db, clients.ana));
    server.workspace.clients.clear();
    giveRoutine(context, clients.ana, 'Nueva');
    publish(clients.ana);
    expect(await sync()).toBe('synced');
    expect(synchronizer.report().message).toContain('Invitala de nuevo');
    expect(spaceOf(clients.ana)).toMatchObject({ access: 'revoked', publishedAt: null });
    server.log.length = 0;
    await sync();
    expect(server.log).toEqual(['GET status', 'GET events']);
    invite(clients.ana);
    publish(clients.ana);
    expect(await sync()).toBe('synced');
    expect(publishedOnServer(clients.ana)?.revision).toBe(1);
  });
});

describe('respaldo viejo, revisiones y cuenta', () => {
  it('restaurar un respaldo viejo salta la revisión y baja otra vez lo que falta sin duplicar', async () => {
    prepare(clients.ana);
    await sync();
    const uid = clientUid(db, clients.ana);
    const events = [workoutEvent(), workoutEvent()];
    server.addEvent(uid, events[0]);
    await sync();
    db.pragma('wal_checkpoint(TRUNCATE)');
    copyFileSync(join(folder, 'datos.db'), join(folder, 'respaldo.db'));
    for (const name of ['Dos', 'Tres', 'Cuatro']) {
      giveDiet(context, clients.ana, name);
      publish(clients.ana);
      await sync();
    }
    server.addEvent(uid, events[1]);
    await sync();
    expect(publishedOnServer(clients.ana)?.revision).toBe(4);
    synchronizer.stop();
    db = open('respaldo.db');
    context = enabledContext(db);
    synchronizerFor(context);
    giveDiet(context, clients.ana, 'La del respaldo');
    publish(clients.ana);
    expect(await sync()).toBe('synced');
    expect(publishedOnServer(clients.ana)).toMatchObject({
      revision: 5,
      snapshot: { diet: { name: 'La del respaldo' } },
    });
    expect(eventUids()).toEqual(events.map(({ id }) => id));
  });

  it('un segundo 409 no gira: queda pendiente y se avisa', async () => {
    prepare(clients.ana);
    server.faultOf = (step) =>
      step === 'PUT snapshot' ? { status: 409, body: { currentRevision: 9 } } : null;
    expect(await sync()).toBe('rejected');
    expect(server.log.filter((step) => step === 'PUT snapshot')).toHaveLength(2);
    server.faultOf = () => null;
    expect(await sync()).toBe('synced');
    expect(publishedOnServer(clients.ana)?.revision).toBe(10);
  });

  it('401: se inscribe otra vez una sola vez y sube todo de nuevo', async () => {
    prepare(clients.ana);
    prepare(clients.beto);
    await sync();
    server.forgetTokens();
    server.log.length = 0;
    expect(await sync()).toBe('synced');
    expect(server.log.filter((step) => step === 'POST enroll')).toHaveLength(1);
    expect(server.workspace.clients.size).toBe(2);
    server.faultOf = (step) => (step === 'GET events' ? { status: 401 } : null);
    server.log.length = 0;
    expect(await sync()).toBe('rejected');
    expect(server.log).toEqual([
      'GET status',
      'GET events',
      'GET status',
      'POST enroll',
      'GET status',
      'GET events',
    ]);
  });

  it('si cambia la dirección del servidor, se inscribe en el nuevo y sube todo', async () => {
    prepare(clients.ana);
    await sync();
    server = new FakePlatformServer();
    synchronizerFor({ ...context, serverUrl: 'https://otro.test' });
    synchronizer.allowServerChange();
    expect(await sync()).toBe('synced');
    expect(publishedOnServer(clients.ana)?.snapshot.clientName).toBe('Ana Ficticia');
  });

  it('si el servidor perdió registros, vuelve a pedir desde el principio', async () => {
    prepare(clients.ana);
    await sync();
    db.prepare('UPDATE platform_settings SET events_cursor = 50').run();
    const event = workoutEvent();
    server.addEvent(clientUid(db, clients.ana), event);
    expect(await sync()).toBe('synced');
    expect(eventUids()).toEqual([event.id]);
  });

  it.each([
    ['sin clave', undefined, 'Falta la clave'],
    ['con otra clave', 'otra-clave-ficticia', 'no reconoce'],
  ])('%s de inscripción avisa y no pierde nada', async (_name, enrollmentKey, message) => {
    prepare(clients.ana);
    synchronizerFor(context, { enrollmentKey });
    expect(await sync()).toBe('rejected');
    expect(synchronizer.report().message).toContain(message);
    expect(spaceOf(clients.ana).publishedAt).not.toBeNull();
  });

  it('un cliente rechazado no frena a los demás', async () => {
    prepare(clients.ana);
    prepare(clients.beto);
    failOnce('PUT snapshot', { status: 400 });
    expect(await sync()).toBe('rejected');
    expect(spaceOf(clients.ana).isUploaded).toBe(false);
    expect(spaceOf(clients.beto).isUploaded).toBe(true);
  });
});

describe('ritmo', () => {
  it('nunca corre dos a la vez y repite si algo cambió mientras corría', async () => {
    let active = 0;
    let most = 0;
    const slowFetch: typeof fetch = async (input, init) => {
      active += 1;
      most = Math.max(most, active);
      await new Promise((resolve) => setImmediate(resolve));
      const response = await server.fetch(input, init);
      active -= 1;
      return response;
    };
    synchronizerFor(context, { fetch: slowFetch });
    const first = synchronizer.sync();
    prepare(clients.ana);
    synchronizer.request();
    await Promise.all([first, synchronizer.sync(), synchronizer.sync()]);
    expect(most).toBe(1);
    expect(spaceOf(clients.ana).isUploaded).toBe(true);
  });

  it('cada 30 segundos si va bien; si no, espera cada vez más hasta un tope', async () => {
    synchronizer.start();
    expect(timers.delays()).toEqual([0]);
    await sync();
    expect(timers.delays()).toEqual([SYNC_INTERVAL_MS]);
    server.faultOf = () => 'lose-request';
    const waits: number[] = [];
    for (let index = 0; index < 8; index += 1) {
      await sync();
      waits.push(...timers.delays());
    }
    expect(waits.slice(0, 4)).toEqual([5_000, 10_000, 20_000, 40_000]);
    expect(waits.at(-1)).toBe(LONGEST_RETRY_MS);
    synchronizer.request();
    expect(timers.delays()).toEqual([0]);
    server.faultOf = () => null;
    await sync();
    expect(timers.delays()).toEqual([SYNC_INTERVAL_MS]);
  });

  it('detenerla a mitad de una petición no toca más la base, ni cerrada', async () => {
    prepare(clients.ana);
    server.onStep = () => {
      synchronizer.stop();
      db.close();
    };
    const finished = vi.fn();
    synchronizerFor(context, { onFinished: finished });
    await synchronizer.sync();
    expect(finished).not.toHaveBeenCalled();
    expect(timers.delays()).toEqual([]);
    expect(server.log).toEqual(['POST enroll']);
    await synchronizer.sync();
    expect(server.log).toEqual(['POST enroll']);
  });

  it('con el reloj atrasado o adelantado sigue sincronizando y guarda la hora que hay', async () => {
    prepare(clients.ana);
    await sync();
    const past = { ...context, now: () => new Date('2020-01-01T00:00:00.000Z') };
    synchronizerFor(past);
    server.addEvent(clientUid(db, clients.ana), workoutEvent());
    expect(await sync()).toBe('synced');
    expect(eventUids()).toHaveLength(1);
    server.faultOf = (step) =>
      step === 'PUT invitation'
        ? { status: 400, body: { error: { code: 'expiry-too-late', message: '' } } }
        : null;
    synchronizerFor(context);
    invite(clients.ana);
    expect(await sync()).toBe('rejected');
    expect(synchronizer.report().message).toContain('la fecha y la hora');
  });
});

describe('contra un servidor HTTP de verdad', () => {
  it('completa el recorrido, sobrevive respuestas perdidas y deja la base cifrada', async () => {
    const listening = await server.listen();
    httpServer = listening.server;
    context = { ...context, serverUrl: listening.url };
    synchronizerFor(context, { fetch });
    prepare(clients.ana);
    const { code } = invite(clients.ana);
    for (const step of ['PUT invitation', 'PUT snapshot']) {
      failOnce(step, 'lose-response');
      expect(await sync()).toBe('offline');
    }
    expect(await sync()).toBe('synced');
    const event = workoutEvent();
    server.addEvent(clientUid(db, clients.ana), event);
    failOnce('POST events/ack', 'lose-response');
    expect(await sync()).toBe('offline');
    expect(await sync()).toBe('synced');
    expect(eventUids()).toEqual([event.id]);
    expect(publishedOnServer(clients.ana)?.revision).toBe(1);
    const token = [...server.workspaces.keys()][0] ?? '';
    db.pragma('wal_checkpoint(TRUNCATE)');
    for (const name of readdirSync(folder)) {
      const contents = readFileSync(join(folder, name));
      for (const secret of [token, code, 'Ana Ficticia', ENROLLMENT_KEY]) {
        expect(contents.includes(secret), name).toBe(false);
      }
    }
  });

  it('con el servidor apagado queda sin conexión y el coach sigue trabajando', async () => {
    const listening = await server.listen();
    await new Promise((resolve) => listening.server.close(resolve));
    context = { ...context, serverUrl: listening.url };
    synchronizerFor(context, { fetch });
    prepare(clients.ana);
    expect(await sync()).toBe('offline');
    expect(giveRoutine(context, clients.ana, 'Otra').name).toBe('Otra');
  });

  it('no sigue redirecciones, para no entregar el token a otro sitio', async () => {
    let visits = 0;
    const listening = await server.listen();
    httpServer = listening.server;
    httpServer.removeAllListeners('request');
    httpServer.on('request', (_request, response) => {
      visits += 1;
      response.writeHead(307, { Location: '/otro' }).end();
    });
    context = { ...context, serverUrl: listening.url };
    synchronizerFor(context, { fetch });
    expect(await sync()).toBe('offline');
    expect(visits).toBe(1);
  });
});
