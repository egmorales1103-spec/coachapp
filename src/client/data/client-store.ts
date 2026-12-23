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
import type { ExitMark } from './exit-mark';
import type { LocalDatabase } from './local-database';
import {
  everythingErased,
  heldDiscarded,
  type LocalOperation,
  recordDiscarded,
  recordQueued,
  recordRejected,
  recordRetried,
  recordsAcknowledged,
  SessionChangedError,
  StaleWorkoutError,
  sessionClosed,
  sessionExpired,
  sessionStarted,
  signOutConfirmed,
  spaceReceived,
  spaceRecognized,
  workoutFinished,
} from './local-operations';
import {
  asksDeletion,
  EMPTY_DATA,
  heldCount,
  knownEventsOf,
  type LocalData,
  mergeEvents,
  type QueuedRecord,
  unmatchedHeld,
} from './local-records';
import { MAX_AUTOMATIC_ATTEMPTS, retryDelay, type SendResult, sendQueue } from './queue-sender';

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
  unmatchedRecords: number;
  hasUnmatchedDeletion: boolean;
  isSignOutPending: boolean;
  isSpaceFull: boolean;
  isUnsaved: boolean;
  storageProblem: string | null;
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
  exitMark: ExitMark;
  now?: () => Date;
  isNetworkUp?: () => boolean;
}

export type DeletionResult = 'confirmed' | 'waiting' | 'at-risk';

export type ChangeResult = 'saved' | 'unsaved' | 'replaced';

interface UnsavedMemory {
  sessionId: string | null;
  workoutId: string | null;
}

const UNSAVED_MESSAGE =
  'Este dispositivo no está guardando los cambios, quizá por falta de espacio. Podés seguir, pero si cerrás la app se pierde lo nuevo que no se haya enviado.';
const NOT_ERASED_MESSAGE =
  'No se pudieron borrar los datos de este dispositivo. Borralos desde los ajustes del navegador, en los datos de este sitio.';
const SAVED_AGAIN_MESSAGE = 'Listo: todo quedó guardado en este dispositivo.';
const OTHER_WINDOW_MESSAGE =
  'Este entrenamiento siguió en otra ventana. Te mostramos lo último que se guardó.';
const UNEXPECTED_MESSAGE = 'Algo falló al actualizar tus datos. Probá de nuevo.';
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
    case 'space-mismatch':
      return 'En este dispositivo se abrió otro espacio. Revisá de quién es antes de seguir.';
    case 'unavailable':
      if (outcome.cause === 'network') return NO_CONNECTION_MESSAGE;
      return outcome.cause === 'busy' ? TOO_MANY_ATTEMPTS_MESSAGE : SERVER_DOWN_MESSAGE;
  }
}

export class ClientStore {
  readonly #options: StoreOptions;
  readonly #listeners = new Set<() => void>();
  #database: LocalDatabase | null = null;
  readonly #writer = crypto.randomUUID();
  #data: LocalData = EMPTY_DATA;
  #unsaved: UnsavedMemory | null = null;
  #flushing: Promise<boolean> | null = null;
  #isEntering = false;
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
    unmatchedRecords: 0,
    hasUnmatchedDeletion: false,
    isSignOutPending: false,
    isSpaceFull: false,
    isUnsaved: false,
    storageProblem: null,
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
    this.#update({
      space: data.saved?.space ?? null,
      receivedAt: data.saved?.receivedAt ?? null,
      events: mergeEvents(knownEventsOf(data), data.queue),
      queue: data.queue,
      workout: data.workout,
      heldRecords: heldCount(data.held),
      unmatchedRecords: heldCount(unmatchedHeld(data)),
      hasUnmatchedDeletion: asksDeletion(unmatchedHeld(data).flatMap(({ events }) => events)),
      isSignOutPending: data.isSignOutPending,
      ...changes,
    });
  }

  #requireDatabase(): LocalDatabase {
    if (!this.#database) throw new Error('El almacenamiento local todavía no está abierto');
    return this.#database;
  }

  #withLatestWorkout(data: LocalData, changesBefore: number): LocalData {
    const isOutdated = this.#workoutChanges !== changesBefore;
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

  dismissStorageProblem(): void {
    this.#update({ storageProblem: null });
  }

  async start(): Promise<void> {
    let data: LocalData;
    try {
      this.#database = await this.#options.openDatabase();
      data = await this.#database.read();
    } catch (error) {
      this.#update({ phase: 'broken', problem: BROKEN_MESSAGE });
      throw error;
    }
    try {
      await this.#resume(data);
    } catch (error) {
      this.#update({ problem: UNEXPECTED_MESSAGE });
      throw error;
    } finally {
      this.#leaveStarting();
    }
  }

  #leaveStarting(): void {
    if (this.#state.phase !== 'starting') return;
    const { sessionId, saved } = this.#data;
    const phase = sessionId ? 'unreachable' : 'entry';
    this.#update({ phase: saved?.space.consentVersion === CONSENT_VERSION ? 'ready' : phase });
  }

  async #resume(data: LocalData): Promise<void> {
    if (this.#options.exitMark.isSet()) {
      this.#data = data;
      await this.signOut();
      return;
    }
    if (data.isSignOutPending) {
      this.#adopt(data, { phase: 'entry', entryReason: 'signed-out' });
      await this.sync();
      return;
    }
    if (!data.sessionId) {
      this.#adopt(data);
      await this.#findServerSession();
      return;
    }
    const isUsable = data.saved?.space.consentVersion === CONSENT_VERSION;
    this.#adopt(data, { phase: isUsable ? 'ready' : 'starting' });
    await this.#closeForgottenWorkout();
    await this.sync();
  }

  async #findServerSession(): Promise<void> {
    const outcome = await this.#options.api.loadSpace(null);
    if (outcome.kind === 'ok' || outcome.kind === 'consent-required') {
      await this.#beginSession(outcome.kind === 'ok' ? outcome.value.spaceId : outcome.spaceId);
      await this.sync();
      return;
    }
    this.#update({ phase: 'entry', isOffline: outcome.kind === 'unavailable' });
  }

  async #finishSignOut(): Promise<void> {
    const outcome = await this.#options.api.logout();
    if (!this.#data.isSignOutPending) return;
    if (outcome.kind !== 'ok') {
      this.#scheduleRetry();
      return;
    }
    this.#failedAttempts = 0;
    await this.#change(signOutConfirmed);
  }

  async #closeForgottenWorkout(): Promise<void> {
    const { workout } = this.#data;
    if (!workout || stageOf(workout) !== 'summary' || workout.sets.length === 0) return;
    await this.finishWorkout();
  }

  async #followOtherWindow(): Promise<void> {
    if (!this.#database) return;
    const previous = this.#data.sessionId;
    await this.#reload();
    if (this.#data.sessionId && this.#data.sessionId !== previous) await this.sync();
  }

  async #reload(): Promise<void> {
    const previous = this.#data.sessionId;
    const changesBefore = this.#workoutChanges;
    let disk: LocalData;
    try {
      disk = await this.#requireDatabase().read();
    } catch {
      this.#keepInMemory(this.#data.workout?.id ?? null);
      this.#warnUnsaved(UNSAVED_MESSAGE);
      return;
    }
    if (this.#unsaved?.sessionId === disk.sessionId) return;
    if (this.#unsaved) this.#forgetUnsaved();
    const data = this.#withLatestWorkout(disk, changesBefore);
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

  #keepInMemory(workoutId: string | null, sessionId = this.#data.sessionId): void {
    this.#unsaved ??= { sessionId, workoutId };
  }

  #forgetUnsaved(): void {
    this.#unsaved = null;
    this.#update({ isUnsaved: false, storageProblem: null });
  }

  #warnUnsaved(message: string): void {
    if (this.#unsaved && !this.#state.isUnsaved) {
      this.#update({ isUnsaved: true, storageProblem: message });
    }
  }

  async #followDisk(error: unknown): Promise<boolean> {
    if (error instanceof StaleWorkoutError) {
      await this.#reload();
      this.announce(OTHER_WINDOW_MESSAGE);
      return true;
    }
    if (error instanceof SessionChangedError) {
      await this.#reload();
      return true;
    }
    return false;
  }

  async #change(
    operation: LocalOperation,
    changes: Partial<ClientState> = {},
  ): Promise<ChangeResult> {
    if (!this.#unsaved) {
      const { sessionId, workout } = this.#data;
      const changesBefore = this.#workoutChanges;
      try {
        const saved = await this.#requireDatabase().applyInSession(sessionId, operation);
        if (!this.#unsaved) {
          this.#adopt(this.#withLatestWorkout(saved, changesBefore), changes);
          this.#options.channel.notify();
          return 'saved';
        }
      } catch (error) {
        if (await this.#followDisk(error)) return 'replaced';
        this.#keepInMemory(workout?.id ?? null);
      }
    }
    this.#adopt(operation(this.#data), changes);
    return (await this.#saveMemory()) ? 'saved' : 'unsaved';
  }

  async #replaceSession(
    operation: LocalOperation,
    changes: Partial<ClientState>,
    isNewCookie = false,
  ): Promise<void> {
    this.#cancelRetry();
    const database = this.#requireDatabase();
    const previous = this.#unsaved ? this.#unsaved.sessionId : this.#data.sessionId;
    const apply = (work: LocalOperation) =>
      isNewCookie ? database.apply(work) : database.applyInSession(previous, work);
    if (!this.#unsaved) {
      try {
        this.#adopt(await apply(operation), changes);
        this.#options.channel.notify();
        return;
      } catch (error) {
        if (await this.#followDisk(error)) return;
      }
    }
    this.#adopt(operation(this.#data), changes);
    try {
      await apply(everythingErased);
      this.#unsaved = { sessionId: null, workoutId: null };
      this.#options.channel.notify();
    } catch (error) {
      if (error instanceof SessionChangedError) {
        await this.#followDisk(error);
        return;
      }
      this.#unsaved = { sessionId: previous, workoutId: null };
      this.#update({ isUnsaved: true, storageProblem: NOT_ERASED_MESSAGE });
    }
    await this.#saveMemory();
  }

  #saveMemory(): Promise<boolean> {
    this.#flushing ??= this.#writeMemory().finally(() => {
      this.#flushing = null;
    });
    return this.#flushing;
  }

  async #writeMemory(): Promise<boolean> {
    while (this.#unsaved) {
      const memory = this.#data;
      let saved: LocalData;
      try {
        saved = await this.#requireDatabase().replace(memory, this.#unsaved);
      } catch (error) {
        if (error instanceof SessionChangedError) await this.#reload();
        else this.#warnUnsaved(UNSAVED_MESSAGE);
        return false;
      }
      if (this.#data !== memory) {
        this.#unsaved = { sessionId: saved.sessionId, workoutId: saved.workout?.id ?? null };
        continue;
      }
      const wasWarned = this.#state.isUnsaved;
      this.#forgetUnsaved();
      this.#options.exitMark.clear();
      this.#adopt(saved);
      this.#options.channel.notify();
      if (wasWarned) this.announce(SAVED_AGAIN_MESSAGE);
    }
    return true;
  }

  async retrySaving(): Promise<void> {
    if (this.#unsaved) await this.#saveMemory();
  }

  async #beginSession(spaceId: string): Promise<void> {
    await this.#replaceSession(
      sessionStarted(crypto.randomUUID(), spaceId),
      { phase: 'starting', isSpaceFull: false },
      true,
    );
    this.#clearExitMark();
  }

  #clearExitMark(): void {
    const isDiskClean = this.#unsaved === null || this.#unsaved.sessionId === null;
    if (isDiskClean) this.#options.exitMark.clear();
  }

  async #restartSession(): Promise<void> {
    await this.#replaceSession(sessionStarted(crypto.randomUUID(), null), {
      phase: 'starting',
      isSpaceFull: false,
      isOffline: false,
    });
    this.#needsAnotherSync = true;
  }

  async #askConsent(spaceId: string): Promise<void> {
    if (this.#data.spaceId !== null && this.#data.spaceId !== spaceId) {
      await this.#restartSession();
      return;
    }
    if (this.#data.spaceId === spaceId) {
      this.#update({ phase: 'consent', isOffline: false });
      return;
    }
    await this.#change(spaceRecognized(spaceId), { phase: 'consent', isOffline: false });
  }

  async enter(code: string): Promise<Result<null>> {
    this.#isEntering = true;
    try {
      await this.#syncing;
      const outcome = await this.#options.api.redeem(code);
      if (outcome.kind !== 'ok') return fail('redeem-failed', failureMessage(outcome));
      await this.#beginSession(outcome.value.spaceId);
      return ok(null);
    } finally {
      this.#isEntering = false;
      await this.sync();
    }
  }

  async acceptConsent(): Promise<Result<null>> {
    const { spaceId } = this.#data;
    if (spaceId === null) {
      await this.sync();
      return fail('space-unknown', NO_CONNECTION_MESSAGE);
    }
    const outcome = await this.#options.api.consent(spaceId);
    if (outcome.kind === 'space-mismatch') {
      await this.sync();
      return fail('space-mismatch', failureMessage(outcome));
    }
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
    const isMarked = this.#options.exitMark.set();
    await this.#replaceSession(sessionClosed, {
      phase: 'entry',
      entryReason: 'signed-out',
      isSpaceFull: false,
    });
    if (!this.#unsaved) this.#options.exitMark.clear();
    else if (!isMarked) this.#update({ storageProblem: NOT_ERASED_MESSAGE });
    await this.sync();
  }

  async discardHeld(): Promise<void> {
    await this.#change(heldDiscarded);
  }

  async exportData(): Promise<Result<Blob>> {
    const outcome = await this.#options.api.exportData(this.#data.spaceId);
    if (outcome.kind === 'ok') return ok(outcome.value);
    if (outcome.kind === 'unauthorized') await this.#expire();
    if (outcome.kind === 'space-mismatch') await this.sync();
    return fail('export-failed', failureMessage(outcome));
  }

  async record(event: ClientEvent): Promise<ChangeResult> {
    if (!this.#data.sessionId) return 'replaced';
    const result = await this.#change(recordQueued(event, this.#now().toISOString()));
    void this.sync();
    return result;
  }

  async requestDeletion(): Promise<DeletionResult> {
    const isAsked = () => this.#data.queue.some(({ event }) => event.type === 'deletion-request');
    if (!isAsked()) {
      await this.record({
        type: 'deletion-request',
        id: crypto.randomUUID(),
        requestedAt: this.#now().toISOString(),
      });
    }
    await this.resumeSync();
    if (!isAsked()) return 'confirmed';
    return this.#unsaved ? 'at-risk' : 'waiting';
  }

  async #changeWorkout(next: WorkoutSession | null, isCheckpoint: boolean): Promise<void> {
    const { sessionId, workout: previous } = this.#data;
    if (!sessionId) return;
    const workout = next && {
      ...next,
      revision: { version: (previous?.revision.version ?? 0) + 1, writer: this.#writer },
    };
    this.#workoutChanges += 1;
    this.#data = { ...this.#data, workout };
    this.#update({ workout });
    if (!this.#unsaved) {
      try {
        await this.#requireDatabase().saveWorkout(sessionId, workout, previous?.revision ?? null);
        this.#options.channel.notify();
        return;
      } catch (error) {
        if (!this.#unsaved && (await this.#followDisk(error))) return;
        this.#keepInMemory(previous?.id ?? null);
        this.#warnUnsaved(UNSAVED_MESSAGE);
      }
    }
    if (isCheckpoint) await this.#saveMemory();
  }

  startWorkout(session: WorkoutSession): Promise<void> {
    return this.#changeWorkout(session, true);
  }

  async applyToWorkout(action: WorkoutAction): Promise<void> {
    const { workout } = this.#data;
    if (!workout) return;
    await this.#changeWorkout(applyWorkoutAction(workout, action), action.type === 'log-set');
  }

  async finishWorkout(): Promise<ChangeResult> {
    const { workout } = this.#data;
    if (!workout) return 'replaced';
    const now = this.#now();
    const event = toWorkoutEvent(workout, now);
    const result = await this.#change(workoutFinished(event, now.toISOString(), workout.revision));
    void this.sync();
    return result;
  }

  discardWorkout(): Promise<void> {
    return this.#changeWorkout(null, true);
  }

  async retryRecord(id: string): Promise<void> {
    await this.#change(recordRetried(id));
    await this.sync();
  }

  async discardRecord(id: string): Promise<void> {
    await this.#change(recordDiscarded(id));
  }

  sync(): Promise<void> {
    if (this.#syncing) {
      this.#needsAnotherSync = true;
      return this.#syncing;
    }
    this.#syncing = this.#syncUntilQuiet().finally(() => {
      this.#syncing = null;
      this.#update({ isSyncing: false });
      this.#leaveStarting();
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
    const { sessionId, isSignOutPending } = this.#data;
    if (this.#isEntering || (!sessionId && !isSignOutPending)) return;
    this.#cancelRetry();
    await this.retrySaving();
    if (this.#options.isNetworkUp?.() === false) {
      this.#reportUnreachable();
      return;
    }
    if (!sessionId) {
      await this.#finishSignOut();
      return;
    }
    this.#update({ isSyncing: true });
    const sent = await this.#sendPending(sessionId);
    if (this.#data.sessionId !== sessionId) return;
    if (sent === 'unauthorized') {
      await this.#expire();
      return;
    }
    if (sent === 'space-mismatch') {
      await this.#restartSession();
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
    if (sent !== 'incomplete') this.#update({ isSpaceFull: sent === 'storage-full' });
    await this.#refreshSpace(sessionId);
    if (sent !== 'sent') this.#scheduleRetry();
    else if (!this.#state.isOffline) this.#failedAttempts = 0;
  }

  async #sendPending(sessionId: string): Promise<SendResult> {
    await this.#reload();
    const { spaceId } = this.#data;
    if (this.#data.sessionId !== sessionId) return 'incomplete';
    const pending = this.#data.queue
      .filter(({ status }) => status === 'pending')
      .map(({ event }) => event);
    if (pending.length === 0) return 'sent';
    if (spaceId === null) return 'incomplete';
    const changeIfCurrent = async (operation: LocalOperation) => {
      if (this.#data.sessionId === sessionId) await this.#change(operation);
    };
    return sendQueue({
      events: pending,
      spaceId,
      api: this.#options.api,
      acknowledge: (ids) => changeIfCurrent(recordsAcknowledged(ids)),
      reject: (id, reason) => changeIfCurrent(recordRejected(id, reason)),
    });
  }

  async #refreshSpace(sessionId: string): Promise<void> {
    const outcome = await this.#options.api.loadSpace(this.#data.spaceId);
    if (this.#data.sessionId !== sessionId) return;
    const isOtherSpace =
      outcome.kind === 'ok' &&
      this.#data.spaceId !== null &&
      this.#data.spaceId !== outcome.value.spaceId;
    if (isOtherSpace || outcome.kind === 'space-mismatch') {
      await this.#restartSession();
      return;
    }
    if (outcome.kind === 'ok') {
      await this.#receiveSpace(outcome.value);
      return;
    }
    if (outcome.kind === 'unauthorized') {
      await this.#expire();
      return;
    }
    if (outcome.kind === 'consent-required') {
      await this.#askConsent(outcome.spaceId);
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

  async #receiveSpace(space: ClientSpace): Promise<void> {
    const heldBefore = this.#state.heldRecords;
    const hasConsent = space.consentVersion === CONSENT_VERSION;
    const result = await this.#change(spaceReceived(space, this.#now().toISOString()), {
      phase: hasConsent ? 'ready' : 'consent',
      isOffline: false,
    });
    if (result === 'replaced' || this.#state.heldRecords >= heldBefore) return;
    this.announce('Recuperamos los registros que faltaban por enviar.');
    this.#needsAnotherSync = true;
  }

  #reportUnreachable(): void {
    const isWaitingForData = this.#state.phase === 'starting';
    this.#update({
      isOffline: true,
      ...(isWaitingForData ? { phase: 'unreachable' as const } : {}),
    });
  }

  #expire(): Promise<void> {
    return this.#replaceSession(sessionExpired, {
      phase: 'entry',
      entryReason: 'session-ended',
      isOffline: false,
      isSpaceFull: false,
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
