import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ClientApi } from '../src/client/data/client-api';
import { ClientStore } from '../src/client/data/client-store';
import { LocalDatabase } from '../src/client/data/local-database';
import { MAX_AUTOMATIC_ATTEMPTS } from '../src/client/data/queue-sender';
import { startWorkout } from '../src/client/workout/workout-session';
import { CLIENT_API, type ClientSpace, CONSENT_VERSION } from '../src/shared/platform/api';
import type { ClientEvent } from '../src/shared/platform/client-events';
import { dateOf, fakeId, fakeSnapshot } from './support/fake-client-data';

const NOW = new Date(2026, 11, 23, 8, 0, 0);

type Answer = Response | 'offline';

class FakeServer {
  client: 'first' | 'second' = 'first';
  sessionIsValid = false;
  hasConsent = true;
  isOffline = false;
  eventsStatus = 200;
  badEvents = new Set<string>();
  unsavedEvents = new Set<string>();
  received: ClientEvent[] = [];
  requests: string[] = [];

  readonly #json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status });

  readonly #error = (status: number, code: string): Response =>
    this.#json(status, { error: { code, message: `Fallo ${code}` } });

  space(): ClientSpace {
    const isFirst = this.client === 'first';
    return {
      consentVersion: CONSENT_VERSION,
      published: fakeSnapshot({
        now: NOW,
        idOffset: isFirst ? 0 : 1000,
        clientName: isFirst ? 'Gabriela Ficticia' : 'Hugo Ficticio',
      }),
      events: isFirst ? this.received : [],
    };
  }

  answer(path: string, body: unknown): Answer {
    this.requests.push(path);
    if (this.isOffline) return 'offline';
    if (path === CLIENT_API.redeem) {
      this.sessionIsValid = true;
      return this.#json(200, {});
    }
    if (!this.sessionIsValid) return this.#error(401, 'session-required');
    if (path === CLIENT_API.logout) {
      this.sessionIsValid = false;
      return this.#json(200, {});
    }
    if (path === CLIENT_API.consent) {
      this.hasConsent = true;
      return this.#json(200, {});
    }
    const asksDeletion = path === CLIENT_API.events && JSON.stringify(body).includes('deletion-');
    if (!this.hasConsent && !asksDeletion) return this.#error(403, 'consent-required');
    if (path === CLIENT_API.me) return this.#json(200, this.space());
    if (path === CLIENT_API.events) {
      if (this.eventsStatus !== 200) return this.#error(this.eventsStatus, 'fallo');
      const { events } = body as { events: ClientEvent[] };
      if (events.some(({ id }) => this.badEvents.has(id))) return this.#error(400, 'no-valido');
      const known = new Set(this.received.map(({ id }) => id));
      const saved = events.filter(({ id }) => !this.unsavedEvents.has(id));
      this.received.push(...saved.filter(({ id }) => !known.has(id)));
      return this.#json(200, { accepted: saved.map(({ id }) => id) });
    }
    return this.#error(404, 'not-found');
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    const answer = this.answer(String(input), body);
    if (answer === 'offline') throw new TypeError('Failed to fetch');
    return answer;
  };
}

const mealCheck = (number: number): ClientEvent => ({
  type: 'meal-check',
  id: fakeId(number),
  dietId: fakeId(3),
  mealId: fakeId(31),
  mealName: 'Desayuno',
  checkedOn: dateOf(NOW),
  isDone: true,
  changedAt: NOW.toISOString(),
});

function newWorkout() {
  const routine = fakeSnapshot({ now: NOW }).snapshot.routines[0];
  const day = routine?.body.days[0];
  if (!routine || !day) throw new Error('Faltan los datos ficticios');
  const today = dateOf(NOW);
  return startWorkout({ id: fakeId(5000), routine, day, now: NOW, today, references: {} });
}

let server: FakeServer;
let factory: IDBFactory;

function openStore(): ClientStore {
  return new ClientStore({
    openDatabase: () => LocalDatabase.open(factory, () => NOW),
    api: new ClientApi(server.fetch),
    channel: { notify: () => undefined, onChange: () => undefined },
    now: () => NOW,
  });
}

async function enteredStore(): Promise<ClientStore> {
  const store = openStore();
  await store.start();
  await store.enter('F1CT1C1A0001AAAA');
  return store;
}

async function readDisk() {
  const database = await LocalDatabase.open(factory);
  const data = await database.read();
  database.close();
  return data;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  server = new FakeServer();
  factory = new IDBFactory();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('entrada y consentimiento', () => {
  test('la primera visita pide el código', async () => {
    const store = openStore();
    await store.start();
    expect(store.getState()).toMatchObject({ phase: 'entry', entryReason: 'first-visit' });
  });

  test('sin consentir no recibe ni guarda datos', async () => {
    server.hasConsent = false;
    const store = await enteredStore();
    expect(store.getState()).toMatchObject({ phase: 'consent', space: null });
    expect((await readDisk()).saved).toBeNull();
    await store.acceptConsent();
    expect(store.getState().phase).toBe('ready');
  });

  test('una sesión válida sin datos locales se recupera sola', async () => {
    server.sessionIsValid = true;
    const store = openStore();
    await store.start();
    expect(store.getState().phase).toBe('ready');
  });
});

describe('sin conexión', () => {
  test('abre con la última publicación guardada', async () => {
    await enteredStore();
    server.isOffline = true;
    const store = openStore();
    await store.start();
    expect(store.getState()).toMatchObject({ phase: 'ready', isOffline: true });
    expect(store.getState().space?.published?.snapshot.clientName).toBe('Gabriela Ficticia');
  });

  test('lo registrado queda en cola y se envía al volver', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    await store.sync();
    expect((await readDisk()).queue).toHaveLength(1);
    expect(store.getState().events.map(({ id }) => id)).toContain(fakeId(1));
    server.isOffline = false;
    await store.resumeSync();
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(1)]);
    expect(store.getState()).toMatchObject({ queue: [], isOffline: false });
  });

  test('reintenta con espera creciente y se detiene', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    server.requests = [];
    await store.record(mealCheck(1));
    await store.sync();
    for (let round = 0; round < MAX_AUTOMATIC_ATTEMPTS + 5; round += 1) {
      await vi.advanceTimersByTimeAsync(600_000);
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    }
    const attempts = server.requests.length;
    expect(attempts).toBeGreaterThan(MAX_AUTOMATIC_ATTEMPTS / 2);
    expect(attempts).toBeLessThanOrEqual(MAX_AUTOMATIC_ATTEMPTS + 2);
    expect((await readDisk()).queue).toHaveLength(1);
  });

  test('un fallo del servidor no quita nada de la cola', async () => {
    const store = await enteredStore();
    server.eventsStatus = 500;
    await store.record(mealCheck(1));
    await store.sync();
    expect((await readDisk()).queue[0]?.status).toBe('pending');
  });
});

describe('aceptación parcial', () => {
  async function runRetries(): Promise<void> {
    for (let round = 0; round < MAX_AUTOMATIC_ATTEMPTS + 5; round += 1) {
      await vi.advanceTimersByTimeAsync(600_000);
      for (let turn = 0; turn < 20; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  }

  test('lo que no vino en la lista sigue en cola y los reintentos tienen tope', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    for (const number of [1, 2]) await store.record(mealCheck(number));
    await store.sync();
    server.isOffline = false;
    server.unsavedEvents.add(fakeId(2));
    await store.resumeSync();
    expect((await readDisk()).queue).toMatchObject([{ id: fakeId(2), status: 'pending' }]);
    server.requests = [];
    await runRetries();
    const sent = server.requests.filter((path) => path === CLIENT_API.events).length;
    expect(sent).toBeGreaterThan(1);
    expect(sent).toBeLessThanOrEqual(MAX_AUTOMATIC_ATTEMPTS);
    server.unsavedEvents.clear();
    await store.resumeSync();
    expect((await readDisk()).queue).toEqual([]);
  });

  test('un espacio lleno no descarta nada ni impide recibir la publicación', async () => {
    const store = await enteredStore();
    server.eventsStatus = 507;
    server.requests = [];
    await store.record(mealCheck(1));
    await store.sync();
    expect((await readDisk()).queue).toMatchObject([{ status: 'pending' }]);
    expect(server.requests).toContain(CLIENT_API.me);
    expect(store.getState().isOffline).toBe(false);
  });

  test('un 503 pasajero se reintenta solo', async () => {
    const store = await enteredStore();
    server.eventsStatus = 503;
    await store.record(mealCheck(1));
    await store.sync();
    server.eventsStatus = 200;
    await runRetries();
    expect((await readDisk()).queue).toEqual([]);
  });

  test('puede pedir el borrado sin haber aceptado', async () => {
    server.hasConsent = false;
    const store = await enteredStore();
    await store.record({
      type: 'deletion-request',
      id: fakeId(9),
      requestedAt: NOW.toISOString(),
    });
    await store.sync();
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(9)]);
    expect(store.getState()).toMatchObject({ phase: 'consent', queue: [] });
  });
});

describe('registros rechazados', () => {
  test('uno malo no traba a los demás y queda a la vista', async () => {
    const store = await enteredStore();
    server.badEvents.add(fakeId(2));
    server.isOffline = true;
    for (const number of [1, 2, 3]) await store.record(mealCheck(number));
    await store.sync();
    server.isOffline = false;
    await store.resumeSync();
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(1), fakeId(3)]);
    expect(store.getState().queue).toMatchObject([
      { id: fakeId(2), status: 'rejected', reason: 'Fallo no-valido' },
    ]);
    server.badEvents.clear();
    await store.retryRecord(fakeId(2));
    expect(store.getState().queue).toEqual([]);
  });
});

describe('entrenamiento guardado en cada toque', () => {
  test('sobrevive a cerrar la app', async () => {
    const store = await enteredStore();
    await store.startWorkout(newWorkout());
    await store.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState().workout).toEqual(store.getState().workout);
    expect(reopened.getState().workout?.sets).toHaveLength(1);
  });

  test('una actualización de fondo no pisa los toques', async () => {
    const store = await enteredStore();
    await store.startWorkout(newWorkout());
    const syncing = store.sync();
    await store.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    await syncing;
    expect(store.getState().workout?.sets).toHaveLength(1);
  });

  test('al guardar pasa a la cola una sola vez', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.startWorkout(newWorkout());
    await store.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    await store.finishWorkout();
    await store.finishWorkout();
    const { queue, workout } = await readDisk();
    expect(queue.map(({ id }) => id)).toEqual([fakeId(5000)]);
    expect(workout).toBeNull();
  });
});

describe('sesión terminada y aislamiento entre clientes', () => {
  async function revokedWithPending(): Promise<ClientStore> {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    await store.sync();
    server.isOffline = false;
    server.sessionIsValid = false;
    await store.resumeSync();
    return store;
  }

  test('un 401 borra los datos del celular y vuelve a la entrada', async () => {
    const store = await revokedWithPending();
    expect(store.getState()).toMatchObject({
      phase: 'entry',
      entryReason: 'session-ended',
      space: null,
      events: [],
      queue: [],
      heldRecords: 1,
    });
    expect(await readDisk()).toMatchObject({ sessionId: null, saved: null, queue: [] });
  });

  test('si vuelve la misma persona se envía lo que faltaba', async () => {
    const store = await revokedWithPending();
    await store.enter('F1CT1C1A0001AAAA');
    await store.sync();
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(1)]);
    expect(store.getState().heldRecords).toBe(0);
  });

  test('si entra otra persona no ve ni envía nada de la anterior', async () => {
    const store = await revokedWithPending();
    server.client = 'second';
    await store.enter('F1CT1C1A0002BBBB');
    await store.sync();
    expect(server.received).toEqual([]);
    expect(store.getState()).toMatchObject({
      phase: 'ready',
      events: [],
      queue: [],
      heldRecords: 0,
    });
    expect((await readDisk()).held).toBeNull();
  });

  test('cerrar sesión borra todo, también sin conexión', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    await store.signOut();
    expect(await readDisk()).toEqual({
      sessionId: null,
      isSignOutPending: true,
      saved: null,
      workout: null,
      held: null,
      queue: [],
    });
    server.isOffline = false;
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState().phase).toBe('entry');
    expect(server.sessionIsValid).toBe(false);
    expect((await readDisk()).isSignOutPending).toBe(false);
  });
});
