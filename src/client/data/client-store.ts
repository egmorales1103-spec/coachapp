import type { ClientSpace } from '../../shared/platform/api';
import { CONSENT_VERSION } from '../../shared/platform/api';
import type { ClientEvent } from '../../shared/platform/client-events';
import type { Result } from '../../shared/result';
import { fail, ok } from '../../shared/result';
import {
  applyWorkoutAction,
  stageOf,
  toWorkoutEvent,
  type WorkoutAction,
  type WorkoutSession,
} from '../workout/workout-session';
import type { ApiFailureOutcome, ClientApi } from './client-api';
import { type LocalDatabase, SessionChangedError } from './local-database';
import { heldCount, type LocalData, mergeEvents, type QueuedRecord } from './local-records';
import { MAX_AUTOMATIC_ATTEMPTS, retryDelay, sendQueue } from './queue-sender';

export type Phase = 'starting' | 'entry' | 'consent' | 'ready' | 'unreachable' | 'broken';
export type EntryReason = 'first-visit' | 'session-ended' | 'signed-out';

export interface ClientState {
  phase: Phase;
  entryReason: EntryReason;
  space: ClientSpace | null;
  receivedAt: string | null;
  events: ClientEvent[];
  queue: QueuedRecord[];
  workout: WorkoutSession | null;
  heldRecords: number;
  isOffline: boolean;
  isSyncing: boolean;
  problem: string | null;
  announcement: { id: number; text: string } | null;
}

export interface SessionChannel {
  notify: () => void;
  onChange: (listener: () => void) => void;
}

interface StoreOptions {
  openDatabase: () => Promise<LocalDatabase>;
  api: ClientApi;
  channel: SessionChannel;
  now?: () => Date;
  isNetworkUp?: () => boolean;
}

const EMPTY_DATA: LocalData = {
  sessionId: null,
  isSignOutPending: false,
  saved: null,
  workout: null,
  held: null,
  queue: [],
};

const STORAGE_MESSAGE =
  'No se pudo guardar en este celular. Liberá espacio y volvé a intentar: el último cambio no quedó guardado.';
const BROKEN_MESSAGE =
  'La app no pudo abrir su almacenamiento en este navegador. Si estás en modo incógnito, abrí el enlace en una ventana normal.';
const NO_CONNECTION_MESSAGE = 'Sin conexión. Revisá tu internet y probá de nuevo.';
const SERVER_DOWN_MESSAGE = 'El servidor no responde. Probá de nuevo en unos minutos.';
const TOO_MANY_ATTEMPTS_MESSAGE =
  'Hubo muchos intentos seguidos. Esperá unos minutos y probá otra vez.';

export function failureMessage(outcome: ApiFailureOutcome): string {
  switch (outcome.kind) {
    case 'rejected':
      return outcome.message;
    case 'unauthorized':
      return 'Tu sesión terminó. Volvé a entrar con un código de tu coach.';
    case 'consent-required':
      return 'Falta que aceptés cómo se usan tus datos.';
    case 'unavailable':
      if (outcome.cause === 'network') return NO_CONNECTION_MESSAGE;
      return outcome.cause === 'busy' ? TOO_MANY_ATTEMPTS_MESSAGE : SERVER_DOWN_MESSAGE;
  }
}

export class ClientStore {
  readonly #options: StoreOptions;
  readonly #listeners = new Set<() => void>();
  #database: LocalDatabase | null = null;
  #data: LocalData = EMPTY_DATA;
  #syncing: Promise<void> | null = null;
  #needsAnotherSync = false;
  #workoutChanges = 0;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #failedAttempts = 0;
  #state: ClientState = {
    phase: 'starting',
    entryReason: 'first-visit',
    space: null,
    receivedAt: null,
    events: [],
    queue: [],
    workout: null,
    heldRecords: 0,
    isOffline: false,
    isSyncing: false,
    problem: null,
    announcement: null,
  };

  constructor(options: StoreOptions) {
    this.#options = options;
    options.channel.onChange(() => void this.#followOtherWindow());
  }

  readonly getState = (): ClientState => this.#state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #now(): Date {
    return this.#options.now?.() ?? new Date();
  }

  #update(changes: Partial<ClientState>): void {
    this.#state = { ...this.#state, ...changes };
    for (const listener of this.#listeners) listener();
  }

  #adopt(data: LocalData, changes: Partial<ClientState> = {}): void {
    this.#data = data;
    const space = data.saved?.space ?? null;
    this.#update({
      space,
      receivedAt: data.saved?.receivedAt ?? null,
      events: mergeEvents(space?.events ?? [], data.queue),
      queue: data.queue,
      workout: data.workout,
      heldRecords: heldCount(data.held),
      ...changes,
    });
  }

  #requireDatabase(): LocalDatabase {
    if (!this.#database) throw new Error('El almacenamiento local todavía no está abierto');
    return this.#database;
  }

  async #readData(): Promise<LocalData> {
    const changesBeforeReading = this.#workoutChanges;
    const data = await this.#requireDatabase().read();
    const isOutdated = this.#workoutChanges !== changesBeforeReading;
    return isOutdated && data.sessionId === this.#data.sessionId
      ? { ...data, workout: this.#data.workout }
      : data;
  }

  announce(text: string): void {
    this.#update({ announcement: { id: (this.#state.announcement?.id ?? 0) + 1, text } });
  }

  clearAnnouncement(id: number): void {
    if (this.#state.announcement?.id === id) this.#update({ announcement: null });
  }

  dismissProblem(): void {
    this.#update({ problem: null });
  }

  async start(): Promise<void> {
    try {
      this.#database = await this.#options.openDatabase();
      await this.#resume();
    } catch (error) {
      this.#update({ phase: 'broken', problem: BROKEN_MESSAGE });
      throw error;
    }
  }

  async #resume(): Promise<void> {
    const data = await this.#readData();
    if (data.isSignOutPending) {
      this.#adopt(data, { phase: 'entry', entryReason: 'signed-out' });
      await this.#finishSignOut();
      return;
    }
    if (!data.sessionId) {
      this.#adopt(data, { phase: 'starting' });
      await this.#findServerSession();
      return;
    }
    const isUsable = data.saved?.space.consentVersion === CONSENT_VERSION;
    this.#adopt(data, { phase: isUsable ? 'ready' : 'starting' });
    await this.#closeForgottenWorkout();
    await this.sync();
  }

  async #findServerSession(): Promise<void> {
    const outcome = await this.#options.api.loadSpace();
    if (outcome.kind === 'ok' || outcome.kind === 'consent-required') {
      await this.#requireDatabase().startSession();
      await this.#reload();
      await this.sync();
      return;
    }
    this.#update({ phase: 'entry', isOffline: outcome.kind === 'unavailable' });
  }

  async #finishSignOut(): Promise<void> {
    const outcome = await this.#options.api.logout();
    if (outcome.kind === 'unavailable') return;
    await this.#requireDatabase().confirmSignOut();
  }

  async #closeForgottenWorkout(): Promise<void> {
    const { workout } = this.#data;
    if (!workout || stageOf(workout) !== 'summary' || workout.sets.length === 0) return;
    await this.record(toWorkoutEvent(workout, this.#now()));
  }

  async #followOtherWindow(): Promise<void> {
    if (!this.#database) return;
    const previous = this.#data.sessionId;
    await this.#reload();
    if (this.#data.sessionId && this.#data.sessionId !== previous) await this.sync();
  }

  async #reload(): Promise<void> {
    const previous = this.#data.sessionId;
    const data = await this.#readData();
    if (data.sessionId === null && previous !== null) {
      this.#adopt(data, {
        phase: 'entry',
        entryReason: data.isSignOutPending ? 'signed-out' : 'session-ended',
      });
      return;
    }
    if (data.sessionId !== previous) {
      const isUsable = data.saved?.space.consentVersion === CONSENT_VERSION;
      this.#adopt(data, { phase: isUsable ? 'ready' : 'starting' });
      return;
    }
    this.#adopt(data);
  }

  async #write<T>(
    work: (database: LocalDatabase, sessionId: string) => Promise<T>,
  ): Promise<T | null> {
    const { sessionId } = this.#data;
    if (!sessionId) return null;
    try {
      const result = await work(this.#requireDatabase(), sessionId);
      this.#options.channel.notify();
      return result;
    } catch (error) {
      if (error instanceof SessionChangedError) {
        await this.#reload();
        return null;
      }
      this.#update({ problem: STORAGE_MESSAGE });
      throw error;
    }
  }

  async enter(code: string): Promise<Result<null>> {
    const outcome = await this.#options.api.redeem(code);
    if (outcome.kind !== 'ok') return fail('redeem-failed', failureMessage(outcome));
    await this.#requireDatabase().startSession();
    this.#options.channel.notify();
    this.#adopt(await this.#readData(), { phase: 'starting' });
    await this.sync();
    return ok(null);
  }

  async acceptConsent(): Promise<Result<null>> {
    const outcome = await this.#options.api.consent();
    if (outcome.kind === 'unauthorized') {
      await this.#expire();
      return fail('unauthorized', failureMessage(outcome));
    }
    if (outcome.kind !== 'ok') return fail('consent-failed', failureMessage(outcome));
    this.#update({ phase: 'starting' });
    await this.sync();
    return ok(null);
  }

  async signOut(): Promise<void> {
    this.#cancelRetry();
    await this.#write((database, sessionId) => database.signOut(sessionId));
    this.#adopt(await this.#readData(), {
      phase: 'entry',
      entryReason: 'signed-out',
    });
    await this.#finishSignOut();
  }

  async discardHeld(): Promise<void> {
    await this.#requireDatabase().discardHeld();
    await this.#reload();
  }

  async exportData(): Promise<Result<Blob>> {
    const outcome = await this.#options.api.exportData();
    if (outcome.kind === 'ok') return ok(outcome.value);
    if (outcome.kind === 'unauthorized') await this.#expire();
    return fail('export-failed', failureMessage(outcome));
  }

  async record(event: ClientEvent): Promise<void> {
    await this.#write((database, sessionId) => database.enqueue(sessionId, event));
    await this.#reload();
    void this.sync();
  }

  async startWorkout(session: WorkoutSession): Promise<void> {
    this.#workoutChanges += 1;
    this.#data = { ...this.#data, workout: session };
    this.#update({ workout: session });
    await this.#write((database, sessionId) => database.saveWorkout(sessionId, session));
  }

  async applyToWorkout(action: WorkoutAction): Promise<void> {
    const { workout } = this.#state;
    if (!workout) return;
    await this.startWorkout(applyWorkoutAction(workout, action));
  }

  async finishWorkout(): Promise<void> {
    const { workout } = this.#state;
    if (workout) await this.record(toWorkoutEvent(workout, this.#now()));
  }

  async discardWorkout(): Promise<void> {
    await this.#write((database, sessionId) => database.saveWorkout(sessionId, null));
    await this.#reload();
  }

  async retryRecord(id: string): Promise<void> {
    await this.#write((database, sessionId) => database.retry(sessionId, id));
    await this.#reload();
    await this.sync();
  }

  async discardRecord(id: string): Promise<void> {
    await this.#write((database, sessionId) => database.discard(sessionId, id));
    await this.#reload();
  }

  sync(): Promise<void> {
    if (this.#syncing) {
      this.#needsAnotherSync = true;
      return this.#syncing;
    }
    this.#syncing = this.#syncUntilQuiet().finally(() => {
      this.#syncing = null;
      this.#update({ isSyncing: false });
    });
    return this.#syncing;
  }

  async #syncUntilQuiet(): Promise<void> {
    do {
      this.#needsAnotherSync = false;
      await this.#syncOnce();
    } while (this.#needsAnotherSync);
  }

  async #syncOnce(): Promise<void> {
    const { sessionId } = this.#data;
    if (!sessionId) return;
    this.#cancelRetry();
    if (this.#options.isNetworkUp?.() === false) {
      this.#reportUnreachable();
      return;
    }
    this.#update({ isSyncing: true });
    const sent = await this.#sendPending(sessionId);
    if (sent === 'unauthorized') {
      await this.#expire();
      return;
    }
    if (sent === 'consent-required') {
      this.#update({ phase: 'consent', isOffline: false });
      return;
    }
    if (sent === 'unavailable') {
      this.#reportUnreachable();
      this.#scheduleRetry();
      return;
    }
    await this.#refreshSpace(sessionId);
    if (sent === 'incomplete') this.#scheduleRetry();
    else if (!this.#state.isOffline) this.#failedAttempts = 0;
  }

  async #sendPending(sessionId: string): Promise<Awaited<ReturnType<typeof sendQueue>>> {
    const database = this.#requireDatabase();
    const { queue } = await database.read();
    const pending = queue.filter(({ status }) => status === 'pending').map(({ event }) => event);
    if (pending.length === 0) return 'sent';
    const result = await sendQueue({
      events: pending,
      api: this.#options.api,
      acknowledge: async (ids) => {
        await this.#write(() => database.acknowledge(sessionId, ids));
      },
      reject: async (id, reason) => {
        await this.#write(() => database.reject(sessionId, id, reason));
      },
    });
    await this.#reload();
    return result;
  }

  async #refreshSpace(sessionId: string): Promise<void> {
    const outcome = await this.#options.api.loadSpace();
    if (this.#data.sessionId !== sessionId) return;
    if (outcome.kind === 'ok') {
      await this.#receiveSpace(sessionId, outcome.value);
      return;
    }
    if (outcome.kind === 'unauthorized') {
      await this.#expire();
      return;
    }
    if (outcome.kind === 'consent-required') {
      this.#update({ phase: 'consent', isOffline: false });
      return;
    }
    if (outcome.kind === 'unavailable') {
      this.#reportUnreachable();
      this.#scheduleRetry();
      return;
    }
    const hasSpace = this.#data.saved !== null;
    this.#update({ phase: hasSpace ? 'ready' : 'unreachable', problem: outcome.message });
  }

  async #receiveSpace(sessionId: string, space: ClientSpace): Promise<void> {
    const outcome = await this.#write((database) => database.saveSpace(sessionId, space));
    if (outcome === null) return;
    const hasConsent = space.consentVersion === CONSENT_VERSION;
    this.#adopt(await this.#readData(), {
      phase: hasConsent ? 'ready' : 'consent',
      isOffline: false,
    });
    if (outcome === 'restored') {
      this.announce('Recuperamos los registros que faltaban por enviar.');
      this.#needsAnotherSync = true;
    }
  }

  #reportUnreachable(): void {
    const isWaitingForData = this.#state.phase === 'starting';
    this.#update({
      isOffline: true,
      ...(isWaitingForData ? { phase: 'unreachable' as const } : {}),
    });
  }

  async #expire(): Promise<void> {
    this.#cancelRetry();
    await this.#write((database, sessionId) => database.expireSession(sessionId));
    this.#adopt(await this.#readData(), {
      phase: 'entry',
      entryReason: 'session-ended',
      isOffline: false,
    });
  }

  #scheduleRetry(): void {
    if (this.#failedAttempts >= MAX_AUTOMATIC_ATTEMPTS) return;
    const delay = retryDelay(this.#failedAttempts);
    this.#failedAttempts += 1;
    this.#cancelRetry();
    this.#retryTimer = setTimeout(() => void this.sync(), delay);
  }

  #cancelRetry(): void {
    if (this.#retryTimer !== null) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
  }

  resumeSync(): Promise<void> {
    this.#failedAttempts = 0;
    return this.sync();
  }
}
