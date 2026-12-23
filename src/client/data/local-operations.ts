import type { ClientSpace } from '../../shared/platform/api';
import type { ClientEvent, WorkoutEvent } from '../../shared/platform/client-events';
import { isSameRevision, toWorkoutEvent, type WorkoutRevision } from '../workout/workout-session';
import {
  asksDeletion,
  EMPTY_DATA,
  type HeldRecords,
  knownEventsOf,
  type LocalData,
  mergeEvents,
  type QueuedRecord,
  unmatchedHeld,
} from './local-records';

export type LocalOperation = (data: LocalData) => LocalData;

export class SessionChangedError extends Error {
  override readonly name = 'SessionChangedError';

  constructor() {
    super('La sesión cambió en otra ventana');
  }
}

export class StaleWorkoutError extends Error {
  override readonly name = 'StaleWorkoutError';

  constructor() {
    super('El entrenamiento siguió en otra ventana');
  }
}

export function requireRevision(data: LocalData['workout'], expected: WorkoutRevision | null) {
  if (!isSameRevision(data?.revision ?? null, expected)) throw new StaleWorkoutError();
}

const newRecord = (event: ClientEvent, queuedAt: string): QueuedRecord => ({
  id: event.id,
  event,
  status: 'pending',
  reason: null,
  queuedAt,
});

function withRecord(queue: readonly QueuedRecord[], record: QueuedRecord): QueuedRecord[] {
  return [...queue.filter(({ id }) => id !== record.id), record];
}

function withUnsent(data: LocalData): HeldRecords[] {
  const { spaceId, workout, queue, held } = data;
  const events = queue.map(({ event }) => event);
  if (events.length === 0 && !workout) return held;
  if (asksDeletion([...events, ...knownEventsOf(data)])) return held;
  return [...held, { spaceId, events, workout }];
}

export const sessionStarted =
  (sessionId: string, spaceId: string | null): LocalOperation =>
  (data) => ({ ...EMPTY_DATA, sessionId, spaceId, held: withUnsent(data) });

export const sessionExpired: LocalOperation = (data) => ({
  ...EMPTY_DATA,
  held: withUnsent(data),
});

export const sessionClosed: LocalOperation = () => ({ ...EMPTY_DATA, isSignOutPending: true });

export const signOutConfirmed: LocalOperation = (data) => ({ ...data, isSignOutPending: false });

export const everythingErased: LocalOperation = () => EMPTY_DATA;

function assertSameSpace(data: LocalData, spaceId: string): void {
  if (data.spaceId !== null && data.spaceId !== spaceId) throw new SessionChangedError();
}

export const spaceRecognized =
  (spaceId: string): LocalOperation =>
  (data) => {
    assertSameSpace(data, spaceId);
    return { ...data, spaceId };
  };

export const heldDiscarded: LocalOperation = (data) => {
  if (data.spaceId === null) return { ...data, held: [] };
  const discarded = new Set(unmatchedHeld(data));
  return { ...data, held: data.held.filter((records) => !discarded.has(records)) };
};

function restoreHeld(data: LocalData, held: HeldRecords, now: string): LocalData {
  const known = new Set(knownEventsOf(data).map(({ id }) => id));
  const { workout } = held;
  const cannotResume = workout !== null && data.workout !== null;
  const events =
    cannotResume && workout.sets.length > 0
      ? [...held.events, toWorkoutEvent(workout, new Date(now))]
      : held.events;
  return {
    ...data,
    workout: data.workout ?? workout,
    queue: events
      .filter(({ id }) => !known.has(id))
      .reduce((queue, event) => withRecord(queue, newRecord(event, now)), data.queue),
  };
}

export const spaceReceived =
  (space: ClientSpace, receivedAt: string): LocalOperation =>
  (data) => {
    assertSameSpace(data, space.spaceId);
    const received = new Set(space.events.map(({ id }) => id));
    const older = knownEventsOf(data).filter(({ id }) => !received.has(id));
    const updated: LocalData = {
      ...data,
      spaceId: space.spaceId,
      saved: { space: { ...space, events: [...older, ...space.events] }, receivedAt },
    };
    const isOurs = (held: HeldRecords) => held.spaceId === space.spaceId;
    return data.held
      .filter(isOurs)
      .reduce((current, held) => restoreHeld(current, held, receivedAt), {
        ...updated,
        held: data.held.filter((held) => !isOurs(held)),
      });
  };

export const recordQueued =
  (event: ClientEvent, queuedAt: string): LocalOperation =>
  (data) => ({ ...data, queue: withRecord(data.queue, newRecord(event, queuedAt)) });

export const workoutFinished =
  (event: WorkoutEvent, queuedAt: string, expected: WorkoutRevision): LocalOperation =>
  (data) => {
    requireRevision(data.workout, expected);
    return { ...recordQueued(event, queuedAt)(data), workout: null };
  };

export const recordsAcknowledged =
  (ids: readonly string[]): LocalOperation =>
  (data) => {
    const accepted = data.queue.filter(({ id }) => ids.includes(id));
    const { saved } = data;
    return {
      ...data,
      queue: data.queue.filter(({ id }) => !ids.includes(id)),
      deletionRequest:
        accepted.find(({ event }) => event.type === 'deletion-request')?.event ??
        data.deletionRequest,
      saved: saved && {
        ...saved,
        space: { ...saved.space, events: mergeEvents(saved.space.events, accepted) },
      },
    };
  };

const recordChanged =
  (id: string, changes: Pick<QueuedRecord, 'status' | 'reason'>): LocalOperation =>
  (data) => ({
    ...data,
    queue: data.queue.map((record) => (record.id === id ? { ...record, ...changes } : record)),
  });

export const recordRejected = (id: string, reason: string): LocalOperation =>
  recordChanged(id, { status: 'rejected', reason });

export const recordRetried = (id: string): LocalOperation =>
  recordChanged(id, { status: 'pending', reason: null });

export const recordDiscarded =
  (id: string): LocalOperation =>
  (data) => ({ ...data, queue: data.queue.filter((record) => record.id !== id) });

export function reconcile(
  disk: LocalData,
  memory: LocalData,
  diskWorkoutId: string | null,
): LocalData {
  if (disk.sessionId !== memory.sessionId) return memory;
  if (disk.spaceId !== null && memory.spaceId !== null) assertSameSpace(disk, memory.spaceId);
  const known = new Set([
    ...memory.queue.map(({ id }) => id),
    ...knownEventsOf(memory).map(({ id }) => id),
  ]);
  const hasNewerWorkout = disk.workout !== null && disk.workout.id !== diskWorkoutId;
  return {
    ...memory,
    spaceId: memory.spaceId ?? disk.spaceId,
    queue: [...memory.queue, ...disk.queue.filter(({ id }) => !known.has(id))],
    workout: hasNewerWorkout ? disk.workout : memory.workout,
  };
}
