import type { ClientSpace } from '../../shared/platform/api';
import type { ClientEvent } from '../../shared/platform/client-events';
import type { WorkoutSession } from '../workout/workout-session';
import {
  asksDeletion,
  type HeldOutcome,
  type HeldRecords,
  heldOutcome,
  inQueueOrder,
  type LocalData,
  programIdsOf,
  type QueuedRecord,
  type SavedSpace,
} from './local-records';

const DATABASE_NAME = 'coachdesk-cliente';
const DATABASE_VERSION = 1;
const STATE_STORE = 'state';
const QUEUE_STORE = 'queue';

const KEYS = {
  sessionId: 'session-id',
  signOutPending: 'sign-out-pending',
  space: 'space',
  workout: 'workout',
  held: 'held',
} as const;

export class SessionChangedError extends Error {
  override readonly name = 'SessionChangedError';

  constructor() {
    super('La sesión cambió en otra ventana');
  }
}

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falló la lectura local'));
  });
}

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('El guardado local se canceló'));
  });
}

interface Stores {
  state: IDBObjectStore;
  queue: IDBObjectStore;
}

const readState = async <T>(state: IDBObjectStore, key: string): Promise<T | null> =>
  ((await settle(state.get(key))) as T | undefined) ?? null;

const readRecord = async (queue: IDBObjectStore, id: string): Promise<QueuedRecord | null> =>
  ((await settle(queue.get(id))) as QueuedRecord | undefined) ?? null;

const readQueue = async (queue: IDBObjectStore): Promise<QueuedRecord[]> =>
  inQueueOrder((await settle(queue.getAll())) as QueuedRecord[]);

const newRecord = (event: ClientEvent, queuedAt: string): QueuedRecord => ({
  id: event.id,
  event,
  status: 'pending',
  reason: null,
  queuedAt,
});

async function clearSession({ state, queue }: Stores): Promise<void> {
  state.delete(KEYS.sessionId);
  state.delete(KEYS.space);
  state.delete(KEYS.workout);
  queue.clear();
}

async function holdUnsent({ state, queue }: Stores): Promise<void> {
  const saved = await readState<SavedSpace>(state, KEYS.space);
  const workout = await readState<WorkoutSession>(state, KEYS.workout);
  const events = (await readQueue(queue)).map(({ event }) => event);
  if (events.length === 0 && !workout) return;
  if (asksDeletion([...events, ...(saved?.space.events ?? [])])) return;
  const held: HeldRecords = { programIds: programIdsOf(saved?.space), events, workout };
  state.put(held, KEYS.held);
}

export class LocalDatabase {
  readonly #connection: IDBDatabase;
  readonly #now: () => Date;

  private constructor(connection: IDBDatabase, now: () => Date) {
    this.#connection = connection;
    this.#now = now;
  }

  static async open(
    factory: IDBFactory = indexedDB,
    now: () => Date = () => new Date(),
  ): Promise<LocalDatabase> {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STATE_STORE);
      request.result.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
    };
    const connection = await settle(request);
    connection.onversionchange = () => connection.close();
    return new LocalDatabase(connection, now);
  }

  close(): void {
    this.#connection.close();
  }

  async #run<T>(mode: IDBTransactionMode, work: (stores: Stores) => Promise<T>): Promise<T> {
    const transaction = this.#connection.transaction([STATE_STORE, QUEUE_STORE], mode);
    let isOpen = true;
    const finished = completion(transaction).finally(() => {
      isOpen = false;
    });
    const working = work({
      state: transaction.objectStore(STATE_STORE),
      queue: transaction.objectStore(QUEUE_STORE),
    }).catch((error: unknown) => {
      if (isOpen) transaction.abort();
      throw error;
    });
    const [worked, saved] = await Promise.allSettled([working, finished]);
    if (worked.status === 'rejected') throw worked.reason;
    if (saved.status === 'rejected') throw saved.reason;
    return worked.value;
  }

  #runInSession<T>(sessionId: string, work: (stores: Stores) => Promise<T>): Promise<T> {
    return this.#run('readwrite', async (stores) => {
      const current = await readState<string>(stores.state, KEYS.sessionId);
      if (current !== sessionId) throw new SessionChangedError();
      return work(stores);
    });
  }

  read(): Promise<LocalData> {
    return this.#run('readonly', async ({ state, queue }) => ({
      sessionId: await readState<string>(state, KEYS.sessionId),
      isSignOutPending: (await readState<boolean>(state, KEYS.signOutPending)) ?? false,
      saved: await readState<SavedSpace>(state, KEYS.space),
      workout: await readState<WorkoutSession>(state, KEYS.workout),
      held: await readState<HeldRecords>(state, KEYS.held),
      queue: await readQueue(queue),
    }));
  }

  startSession(): Promise<string> {
    return this.#run('readwrite', async (stores) => {
      await holdUnsent(stores);
      await clearSession(stores);
      const sessionId = crypto.randomUUID();
      stores.state.put(sessionId, KEYS.sessionId);
      stores.state.delete(KEYS.signOutPending);
      return sessionId;
    });
  }

  expireSession(sessionId: string): Promise<void> {
    return this.#runInSession(sessionId, async (stores) => {
      await holdUnsent(stores);
      await clearSession(stores);
    });
  }

  signOut(sessionId: string): Promise<void> {
    return this.#runInSession(sessionId, async (stores) => {
      await clearSession(stores);
      stores.state.delete(KEYS.held);
      stores.state.put(true, KEYS.signOutPending);
    });
  }

  confirmSignOut(): Promise<void> {
    return this.#run('readwrite', async ({ state }) => {
      state.delete(KEYS.signOutPending);
    });
  }

  discardHeld(): Promise<void> {
    return this.#run('readwrite', async ({ state }) => {
      state.delete(KEYS.held);
    });
  }

  saveSpace(sessionId: string, space: ClientSpace): Promise<HeldOutcome> {
    return this.#runInSession(sessionId, async ({ state, queue }) => {
      const receivedAt = this.#now().toISOString();
      state.put({ space, receivedAt } satisfies SavedSpace, KEYS.space);
      const held = await readState<HeldRecords>(state, KEYS.held);
      const outcome = heldOutcome(held, space);
      if (held && outcome === 'restored') {
        const known = new Set(space.events.map(({ id }) => id));
        for (const event of held.events) {
          if (!known.has(event.id)) queue.put(newRecord(event, receivedAt));
        }
        const current = await readState<WorkoutSession>(state, KEYS.workout);
        if (held.workout && !current) state.put(held.workout, KEYS.workout);
      }
      if (outcome === 'restored' || outcome === 'discarded') state.delete(KEYS.held);
      return outcome;
    });
  }

  saveWorkout(sessionId: string, workout: WorkoutSession | null): Promise<void> {
    return this.#runInSession(sessionId, async ({ state }) => {
      if (workout) state.put(workout, KEYS.workout);
      else state.delete(KEYS.workout);
    });
  }

  enqueue(sessionId: string, event: ClientEvent): Promise<void> {
    return this.#runInSession(sessionId, async ({ state, queue }) => {
      queue.put(newRecord(event, this.#now().toISOString()));
      if (event.type === 'workout') state.delete(KEYS.workout);
    });
  }

  acknowledge(sessionId: string, ids: readonly string[]): Promise<void> {
    return this.#runInSession(sessionId, async ({ state, queue }) => {
      const saved = await readState<SavedSpace>(state, KEYS.space);
      const known = new Map((saved?.space.events ?? []).map((event) => [event.id, event]));
      for (const id of ids) {
        const record = await readRecord(queue, id);
        if (!record) continue;
        known.set(id, record.event);
        queue.delete(id);
      }
      if (saved) {
        const space = { ...saved.space, events: [...known.values()] };
        state.put({ ...saved, space } satisfies SavedSpace, KEYS.space);
      }
    });
  }

  #updateRecord(
    sessionId: string,
    id: string,
    changes: Pick<QueuedRecord, 'status' | 'reason'>,
  ): Promise<void> {
    return this.#runInSession(sessionId, async ({ queue }) => {
      const record = await readRecord(queue, id);
      if (record) queue.put({ ...record, ...changes });
    });
  }

  reject(sessionId: string, id: string, reason: string): Promise<void> {
    return this.#updateRecord(sessionId, id, { status: 'rejected', reason });
  }

  retry(sessionId: string, id: string): Promise<void> {
    return this.#updateRecord(sessionId, id, { status: 'pending', reason: null });
  }

  discard(sessionId: string, id: string): Promise<void> {
    return this.#runInSession(sessionId, async ({ queue }) => {
      queue.delete(id);
    });
  }
}
