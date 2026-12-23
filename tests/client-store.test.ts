import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ClientApi } from '../src/client/data/client-api';
import { ClientStore } from '../src/client/data/client-store';
import { createExitMark } from '../src/client/data/exit-mark';
import { LocalDatabase } from '../src/client/data/local-database';
import { MAX_AUTOMATIC_ATTEMPTS } from '../src/client/data/queue-sender';
import { unmatchedRecordsDetail } from '../src/client/shell/unmatched-records-view';
import { startWorkout } from '../src/client/workout/workout-session';
import {
  CLIENT_API,
  type ClientSpace,
  CONSENT_VERSION,
  SPACE_HEADER,
  SPACE_MISMATCH_CODE,
} from '../src/shared/platform/api';
import type { ClientEvent } from '../src/shared/platform/client-events';
import { dateOf, fakeId, fakeSnapshot } from './support/fake-client-data';

const NOW = new Date(2026, 11, 23, 8, 0, 0);

const SPACE_IDS = { first: 'a'.repeat(64), second: 'b'.repeat(64) };

type Answer = Response | 'offline';

class FakeServer {
  client: 'first' | 'second' = 'first';
  sessionIsValid = false;
  hasConsent = true;
  logoutAnswer: { status: number; body: string } | null = null;
  onlyRecent = Number.POSITIVE_INFINITY;
  hasPrograms = true;
  isOffline = false;
  losesRedeemAnswer = false;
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
      spaceId: SPACE_IDS[this.client],
      consentVersion: CONSENT_VERSION,
      published: this.hasPrograms
        ? fakeSnapshot({
            now: NOW,
            idOffset: isFirst ? 0 : 1000,
            clientName: isFirst ? 'Gabriela Ficticia' : 'Hugo Ficticio',
          })
        : null,
      events: isFirst ? this.received.slice(-this.onlyRecent) : [],
    };
  }

  answer(path: string, body: unknown, declared: string | null): Answer {
    this.requests.push(path);
    if (this.isOffline) return 'offline';
    if (path === CLIENT_API.redeem) {
      this.sessionIsValid = true;
      if (this.losesRedeemAnswer) return 'offline';
      return this.#json(200, { spaceId: SPACE_IDS[this.client] });
    }
    if (path === CLIENT_API.logout) {
      if (this.logoutAnswer) {
        return new Response(this.logoutAnswer.body, { status: this.logoutAnswer.status });
      }
      this.sessionIsValid = false;
      return this.#json(200, {});
    }
    if (!this.sessionIsValid) return this.#error(401, 'session-required');
    const mayOmit = path === CLIENT_API.me && declared === null;
    if (!mayOmit && declared !== SPACE_IDS[this.client]) {
      return this.#error(409, SPACE_MISMATCH_CODE);
    }
    if (path === CLIENT_API.consent) {
      this.hasConsent = true;
      return this.#json(200, {});
    }
    const asksDeletion = path === CLIENT_API.events && JSON.stringify(body).includes('deletion-');
    if (!this.hasConsent && !asksDeletion) {
      return this.#json(403, {
        error: { code: 'consent-required', message: 'Falta aceptar' },
        spaceId: SPACE_IDS[this.client],
      });
    }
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
    const answer = this.answer(String(input), body, new Headers(init?.headers).get(SPACE_HEADER));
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
let marks: Map<string, string>;

const markStorage: Storage = {
  get length() {
    return marks.size;
  },
  key: (index) => [...marks.keys()][index] ?? null,
  getItem: (key) => marks.get(key) ?? null,
  setItem: (key, value) => void marks.set(key, value),
  removeItem: (key) => void marks.delete(key),
  clear: () => marks.clear(),
};

function openStore(): ClientStore {
  return new ClientStore({
    openDatabase: () => LocalDatabase.open(factory),
    api: new ClientApi(server.fetch),
    channel: { notify: () => undefined, onChange: () => undefined },
    exitMark: createExitMark(() => markStorage),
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

const openTransaction = IDBDatabase.prototype.transaction;

type PutArguments = Parameters<IDBObjectStore['put']>;

function fillStorage(isFull: (...input: PutArguments) => boolean = () => true): () => void {
  const put = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    ...input: PutArguments
  ) {
    if (isFull(...input)) throw new DOMException('Sin espacio', 'QuotaExceededError');
    return put.apply(this, input);
  });
  return () => spy.mockRestore();
}

const deletionRequest = (): ClientEvent => ({
  type: 'deletion-request',
  id: fakeId(9),
  requestedAt: NOW.toISOString(),
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  server = new FakeServer();
  factory = new IDBFactory();
  marks = new Map();
});

afterEach(() => {
  vi.restoreAllMocks();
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
    expect(store.getState()).toMatchObject({ isOffline: false, isSpaceFull: true });
    server.eventsStatus = 200;
    await store.resumeSync();
    expect(store.getState()).toMatchObject({ queue: [], isSpaceFull: false });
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

  test('si entra otra persona no ve ni envía nada de la anterior y lo decide antes de borrar', async () => {
    const store = await revokedWithPending();
    server.client = 'second';
    await store.enter('F1CT1C1A0002BBBB');
    await store.sync();
    expect(server.received).toEqual([]);
    expect(store.getState()).toMatchObject({
      phase: 'ready',
      events: [],
      queue: [],
      heldRecords: 1,
      unmatchedRecords: 1,
    });
    await store.discardHeld();
    expect(store.getState().heldRecords).toBe(0);
    expect((await readDisk()).held).toEqual([]);
  });

  test('cerrar sesión borra todo, también sin conexión', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    await store.signOut();
    expect(await readDisk()).toEqual({
      sessionId: null,
      spaceId: null,
      isSignOutPending: true,
      saved: null,
      deletionRequest: null,
      workout: null,
      held: [],
      queue: [],
    });
    server.isOffline = false;
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState().phase).toBe('entry');
    expect(server.sessionIsValid).toBe(false);
    expect((await readDisk()).isSignOutPending).toBe(false);
  });

  test('sin programas publicados reconoce igual a la misma persona', async () => {
    const store = await revokedWithPending();
    server.hasPrograms = false;
    await store.enter('F1CT1C1A0001AAAA');
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(1)]);
    expect(store.getState().heldRecords).toBe(0);
  });

  test('una segunda sesión terminada no pisa lo que ya estaba retenido', async () => {
    const store = await revokedWithPending();
    server.client = 'second';
    await store.enter('F1CT1C1A0002BBBB');
    server.isOffline = true;
    await store.record(mealCheck(2));
    await store.sync();
    server.isOffline = false;
    server.sessionIsValid = false;
    await store.resumeSync();
    expect(store.getState().heldRecords).toBe(2);
  });
});

describe('la cookie pasó a otro espacio', () => {
  async function enteredSecondWithoutAnswer(): Promise<ClientStore> {
    const store = await enteredStore();
    await store.record(mealCheck(1));
    await store.sync();
    server.isOffline = true;
    await store.record(mealCheck(2));
    await store.sync();
    server.isOffline = false;
    server.received = [];
    server.client = 'second';
    server.losesRedeemAnswer = true;
    expect(await store.enter('F1CT1C1A0002BBBB')).toMatchObject({ ok: false });
    server.losesRedeemAnswer = false;
    return store;
  }

  test('si se pierde la respuesta del canje no se mezcla ni se envía nada', async () => {
    const store = await enteredSecondWithoutAnswer();
    expect(server.received).toEqual([]);
    expect(store.getState()).toMatchObject({
      phase: 'ready',
      events: [],
      queue: [],
      unmatchedRecords: 1,
    });
    expect(store.getState().space?.published?.snapshot.clientName).toBe('Hugo Ficticio');
    const disk = await readDisk();
    expect(disk).toMatchObject({ spaceId: SPACE_IDS.second, queue: [] });
    expect(disk.held).toMatchObject([{ spaceId: SPACE_IDS.first, events: [{ id: fakeId(2) }] }]);
  });

  test('al volver la primera persona se envía lo suyo', async () => {
    const store = await enteredSecondWithoutAnswer();
    server.client = 'first';
    await store.enter('F1CT1C1A0001AAAA');
    await store.sync();
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(2)]);
    expect(store.getState()).toMatchObject({ phase: 'ready', heldRecords: 0, queue: [] });
  });

  test('sin nada en cola tampoco queda el historial anterior', async () => {
    const store = await enteredStore();
    await store.record(mealCheck(1));
    await store.sync();
    server.client = 'second';
    await store.resumeSync();
    expect(store.getState()).toMatchObject({ phase: 'ready', events: [], heldRecords: 0 });
    expect((await readDisk()).saved?.space.events).toEqual([]);
  });

  test('con el almacenamiento lleno tampoco muestra ni envía lo anterior', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    await store.sync();
    server.isOffline = false;
    server.client = 'second';
    fillStorage();
    await store.resumeSync();
    expect(server.received).toEqual([]);
    expect(store.getState()).toMatchObject({ phase: 'ready', events: [], unmatchedRecords: 1 });
    expect(await readDisk()).toMatchObject({ sessionId: null, saved: null, queue: [] });
  });

  test('la aceptación de una persona no vale para otra', async () => {
    server.hasConsent = false;
    const store = await enteredStore();
    server.client = 'second';
    expect(await store.acceptConsent()).toMatchObject({ ok: false });
    expect(server.hasConsent).toBe(false);
    expect(store.getState().phase).toBe('consent');
    expect((await readDisk()).spaceId).toBe(SPACE_IDS.second);
  });
});

describe('cierre de sesión', () => {
  function blockDisk(): () => void {
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      stores,
      mode,
    ) {
      if (mode === 'readwrite') throw new DOMException('Sin espacio', 'QuotaExceededError');
      return openTransaction.call(this, stores, mode);
    });
    return () => transaction.mockRestore();
  }

  test('si no se pudo borrar ni anotar, al reabrir no muestra datos y cierra igual', async () => {
    const store = await enteredStore();
    const unblock = blockDisk();
    server.isOffline = true;
    await store.signOut();
    expect((await readDisk()).saved).not.toBeNull();
    const blocked = openStore();
    const names: unknown[] = [];
    blocked.subscribe(() => names.push(blocked.getState().space));
    await blocked.start();
    expect(blocked.getState()).toMatchObject({ phase: 'entry', space: null });
    expect(names.every((space) => space === null)).toBe(true);
    unblock();
    server.isOffline = false;
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState()).toMatchObject({ phase: 'entry', isSignOutPending: false });
    expect(server.sessionIsValid).toBe(false);
    expect(await readDisk()).toMatchObject({ sessionId: null, saved: null });
    expect(marks.size).toBe(0);
  });

  test('si se borró pero no se anotó, al reabrir no vuelve a entrar sola', async () => {
    const store = await enteredStore();
    const freeStorage = fillStorage();
    server.isOffline = true;
    await store.signOut();
    freeStorage();
    server.isOffline = false;
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState()).toMatchObject({ phase: 'entry', space: null });
    expect(server.sessionIsValid).toBe(false);
  });

  test('entrar de nuevo quita la marca del cierre', async () => {
    const store = await enteredStore();
    const freeStorage = fillStorage();
    server.isOffline = true;
    await store.signOut();
    expect(marks.size).toBe(1);
    freeStorage();
    server.isOffline = false;
    await store.enter('F1CT1C1A0001AAAA');
    expect(marks.size).toBe(0);
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState().phase).toBe('ready');
  });

  test('sin localStorage el cierre normal funciona igual', async () => {
    const store = await enteredStore();
    vi.spyOn(markStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Bloqueado', 'SecurityError');
    });
    await store.signOut();
    expect(store.getState()).toMatchObject({ phase: 'entry', isSignOutPending: false });
    expect(server.sessionIsValid).toBe(false);
  });

  test.each([
    ['una página que no es del servidor', { status: 200, body: '<html></html>' }],
    ['otra respuesta', { status: 200, body: '{"ok":true}' }],
    ['un rechazo', { status: 403, body: '{}' }],
    ['una caída', { status: 503, body: '{}' }],
  ])('con %s queda pendiente, sin datos y sin volver a entrar', async (_name, answer) => {
    const store = await enteredStore();
    server.logoutAnswer = answer;
    await store.signOut();
    expect(store.getState()).toMatchObject({ phase: 'entry', isSignOutPending: true, space: null });
    expect(await readDisk()).toMatchObject({ sessionId: null, saved: null });
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState()).toMatchObject({ phase: 'entry', entryReason: 'signed-out' });
    expect(server.sessionIsValid).toBe(true);
    server.logoutAnswer = null;
    await reopened.resumeSync();
    expect(server.sessionIsValid).toBe(false);
    expect(reopened.getState().isSignOutPending).toBe(false);
    expect((await readDisk()).isSignOutPending).toBe(false);
  });

  test('entrar de nuevo reemplaza el cierre pendiente y no cierra la sesión nueva', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.signOut();
    server.isOffline = false;
    await store.enter('F1CT1C1A0001AAAA');
    await store.resumeSync();
    expect(store.getState()).toMatchObject({ phase: 'ready', isSignOutPending: false });
    expect(server.sessionIsValid).toBe(true);
  });
});

describe('historial y pedido de borrado', () => {
  test('conserva lo que el servidor ya no manda', async () => {
    const store = await enteredStore();
    for (const number of [1, 2, 3]) await store.record(mealCheck(number));
    await store.sync();
    server.onlyRecent = 1;
    await store.resumeSync();
    const ids = [fakeId(1), fakeId(2), fakeId(3)];
    expect(store.getState().events.map(({ id }) => id)).toEqual(ids);
    expect((await readDisk()).saved?.space.events).toHaveLength(3);
  });

  test('un pedido sin enviar se retiene al cambiar de espacio y no se promete', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    expect(await store.requestDeletion()).toBe('waiting');
    server.isOffline = false;
    server.eventsStatus = 503;
    server.client = 'second';
    await store.enter('HVG0F1CT1C10ARAY');
    expect(store.getState()).toMatchObject({ unmatchedRecords: 2, hasUnmatchedDeletion: true });
    expect(server.received).toEqual([]);
  });

  test('no afirma que el coach no recibió un pedido que quedó sin confirmar', () => {
    const detail = unmatchedRecordsDetail(true);
    expect(detail).not.toContain('no recibió');
    expect(detail).toContain('Si el coach ya retiró ese acceso');
    expect(unmatchedRecordsDetail(false)).not.toContain('pedido');
  });

  test('el pedido queda registrado solo cuando el servidor lo confirma', async () => {
    const store = await enteredStore();
    expect(await store.requestDeletion()).toBe('confirmed');
    expect(server.received.map(({ type }) => type)).toEqual(['deletion-request']);
  });

  test('recuerda el pedido hecho sin aceptar al recargar', async () => {
    server.hasConsent = false;
    const store = await enteredStore();
    await store.record(deletionRequest());
    await store.sync();
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState()).toMatchObject({ phase: 'consent', queue: [] });
    expect(reopened.getState().events).toEqual([deletionRequest()]);
  });
});

describe('dos ventanas con el mismo entrenamiento', () => {
  test('la atrasada no pisa ni termina lo que siguió en la otra', async () => {
    const first = await enteredStore();
    await first.startWorkout(newWorkout());
    const second = openStore();
    await second.start();
    await first.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    await first.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    await Promise.all([
      second.applyToWorkout({ type: 'change-draft', draft: { reps: 3 } }),
      second.applyToWorkout({ type: 'log-set', now: NOW.getTime() }),
      second.applyToWorkout({ type: 'change-draft', draft: { reps: 4 } }),
    ]);
    expect((await readDisk()).workout?.sets).toHaveLength(2);
    expect(second.getState().workout).toEqual(first.getState().workout);
    expect(second.getState().announcement?.text).toContain('otra ventana');
  });

  test('un entrenamiento ya guardado no se guarda otra vez desde la atrasada', async () => {
    const first = await enteredStore();
    await first.startWorkout(newWorkout());
    await first.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    const second = openStore();
    await second.start();
    server.isOffline = true;
    await first.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    await first.finishWorkout();
    expect(await second.finishWorkout()).toBe('replaced');
    const { queue } = await readDisk();
    expect(queue).toHaveLength(1);
    expect(queue[0]?.event).toMatchObject({ sets: [{}, {}] });
    expect(second.getState().workout).toBeNull();
  });
});

describe('almacenamiento lleno', () => {
  test('al reabrir sigue con lo guardado y avisa', async () => {
    const before = await enteredStore();
    await before.startWorkout(newWorkout());
    await before.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    const freeStorage = fillStorage();
    const store = openStore();
    await store.start();
    expect(store.getState()).toMatchObject({ phase: 'ready', isUnsaved: true });
    expect(store.getState().storageProblem).toContain('no está guardando');
    expect(store.getState().workout?.sets).toHaveLength(1);
    await store.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    await store.applyToWorkout({ type: 'change-draft', draft: { reps: 5 } });
    expect(store.getState().workout?.sets).toHaveLength(2);
    expect((await readDisk()).workout?.sets).toHaveLength(1);
    freeStorage();
    await store.retrySaving();
    expect(store.getState()).toMatchObject({ isUnsaved: false, storageProblem: null });
    expect((await readDisk()).workout?.draft.reps).toBe(5);
  });

  test('la primera entrada sigue con lo recibido', async () => {
    const store = openStore();
    await store.start();
    const freeStorage = fillStorage();
    expect(await store.enter('F1CT1C1A0001AAAA')).toMatchObject({ ok: true });
    expect(store.getState()).toMatchObject({ phase: 'ready', isUnsaved: true });
    expect(store.getState().space?.published?.snapshot.clientName).toBe('Gabriela Ficticia');
    expect((await readDisk()).sessionId).toBeNull();
    const reopened = openStore();
    await reopened.start();
    expect(reopened.getState()).toMatchObject({ phase: 'ready', isUnsaved: true });
    freeStorage();
    await store.resumeSync();
    expect((await readDisk()).saved).not.toBeNull();
  });

  test('sin consentimiento también avisa y deja seguir', async () => {
    server.hasConsent = false;
    fillStorage();
    const store = await enteredStore();
    expect(store.getState()).toMatchObject({ phase: 'consent', isUnsaved: true });
    await store.acceptConsent();
    expect(store.getState().phase).toBe('ready');
  });

  test('sin conexión tampoco queda en «starting»', async () => {
    const store = openStore();
    await store.start();
    fillStorage();
    const redeem = server.answer.bind(server);
    vi.spyOn(server, 'answer').mockImplementation((path, body, declared) =>
      path === CLIENT_API.redeem ? redeem(path, body, declared) : 'offline',
    );
    await store.enter('F1CT1C1A0001AAAA');
    expect(store.getState()).toMatchObject({ phase: 'unreachable', isUnsaved: true });
  });

  test('un entrenamiento terminado se envía aunque no se pueda guardar', async () => {
    const store = await enteredStore();
    await store.startWorkout(newWorkout());
    fillStorage();
    await store.applyToWorkout({ type: 'log-set', now: NOW.getTime() });
    expect(await store.finishWorkout()).toBe('unsaved');
    await store.sync();
    expect(server.received.map(({ id }) => id)).toEqual([fakeId(5000)]);
    expect(store.getState()).toMatchObject({ phase: 'ready', workout: null, queue: [] });
  });

  test('cerrar sesión y perder el acceso borran igual los datos', async () => {
    const store = await enteredStore();
    server.isOffline = true;
    await store.record(mealCheck(1));
    fillStorage();
    await store.signOut();
    expect(store.getState()).toMatchObject({ phase: 'entry', isSignOutPending: true });
    expect(await readDisk()).toMatchObject({ sessionId: null, saved: null, queue: [] });
  });

  test('entrar con otro código no deja en disco a la persona anterior', async () => {
    const store = await enteredStore();
    fillStorage();
    server.client = 'second';
    await store.enter('F1CT1C1A0002BBBB');
    expect(store.getState().space?.published?.snapshot.clientName).toBe('Hugo Ficticio');
    expect(await readDisk()).toMatchObject({ sessionId: null, saved: null });
  });

  test('el pedido de borrado solo se da por hecho si se guardó o llegó', async () => {
    const store = await enteredStore();
    fillStorage();
    server.isOffline = true;
    expect(await store.requestDeletion()).toBe('at-risk');
    expect(await store.requestDeletion()).toBe('at-risk');
    expect(store.getState().queue).toHaveLength(1);
    server.isOffline = false;
    expect(await store.requestDeletion()).toBe('confirmed');
    expect(server.received).toHaveLength(1);
  });
});
