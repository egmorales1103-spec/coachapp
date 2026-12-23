import type { WorkoutRevision, WorkoutSession } from '../workout/workout-session';
import { type LocalOperation, reconcile, requireRevision } from './local-operations';
import { EMPTY_DATA, inQueueOrder, type LocalData, type QueuedRecord } from './local-records';

const DATABASE_NAME = 'coachdesk-cliente';
const DATABASE_VERSION = 1;
const STATE_STORE = 'state';
const QUEUE_STORE = 'queue';

type StateField = Exclude<keyof LocalData, 'queue'>;

const STATE_KEYS: Readonly<Record<StateField, string>> = {
  sessionId: 'session-id',
  isSignOutPending: 'sign-out-pending',
  saved: 'space',
  deletionRequest: 'deletion-request',
  workout: 'workout',
  held: 'held',
};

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

async function readField<Field extends StateField>(
  { state }: Stores,
  name: Field,
): Promise<LocalData[Field]> {
  const value = (await settle(state.get(STATE_KEYS[name]))) as LocalData[Field] | undefined;
  return value ?? EMPTY_DATA[name];
}

const readAll = async (stores: Stores): Promise<LocalData> => ({
  sessionId: await readField(stores, 'sessionId'),
  isSignOutPending: await readField(stores, 'isSignOutPending'),
  saved: await readField(stores, 'saved'),
  deletionRequest: await readField(stores, 'deletionRequest'),
  workout: await readField(stores, 'workout'),
  held: await readField(stores, 'held'),
  queue: inQueueOrder((await settle(stores.queue.getAll())) as QueuedRecord[]),
});

const isEmpty = (value: LocalData[StateField]): boolean =>
  value === null || value === false || (Array.isArray(value) && value.length === 0);

function writeDifferences({ state, queue }: Stores, before: LocalData, after: LocalData): void {
  const kept = new Set(after.queue.map(({ id }) => id));
  for (const { id } of before.queue) if (!kept.has(id)) queue.delete(id);
  const unchanged = new Set(before.queue);
  for (const record of after.queue) if (!unchanged.has(record)) queue.put(record);
  for (const name of Object.keys(STATE_KEYS) as StateField[]) {
    if (after[name] === before[name]) continue;
    if (isEmpty(after[name])) state.delete(STATE_KEYS[name]);
    else state.put(after[name], STATE_KEYS[name]);
  }
}

export class LocalDatabase {
  readonly #connection: IDBDatabase;

  private constructor(connection: IDBDatabase) {
    this.#connection = connection;
  }

  static async open(factory: IDBFactory = indexedDB): Promise<LocalDatabase> {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STATE_STORE);
      request.result.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
    };
    const connection = await settle(request);
    connection.onversionchange = () => connection.close();
    return new LocalDatabase(connection);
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

  read(): Promise<LocalData> {
    return this.#run('readonly', readAll);
  }

  apply(operation: LocalOperation): Promise<LocalData> {
    return this.#run('readwrite', async (stores) => {
      const before = await readAll(stores);
      const after = operation(before);
      writeDifferences(stores, before, after);
      return after;
    });
  }

  applyInSession(sessionId: string | null, operation: LocalOperation): Promise<LocalData> {
    return this.apply((data) => {
      if (data.sessionId !== sessionId) throw new SessionChangedError();
      return operation(data);
    });
  }

  replace(
    memory: LocalData,
    expected: { sessionId: string | null; workoutId: string | null },
  ): Promise<LocalData> {
    return this.applyInSession(expected.sessionId, (disk) =>
      reconcile(disk, memory, expected.workoutId),
    );
  }

  saveWorkout(
    sessionId: string,
    workout: WorkoutSession | null,
    expected: WorkoutRevision | null,
  ): Promise<void> {
    return this.#run('readwrite', async (stores) => {
      if ((await readField(stores, 'sessionId')) !== sessionId) throw new SessionChangedError();
      requireRevision(await readField(stores, 'workout'), expected);
      if (workout) stores.state.put(workout, STATE_KEYS.workout);
      else stores.state.delete(STATE_KEYS.workout);
    });
  }
}
