import type { ClientSpace } from '../../shared/platform/api';
import type { ClientEvent } from '../../shared/platform/client-events';
import type { WorkoutSession } from '../workout/workout-session';

export type QueueStatus = 'pending' | 'rejected';

export interface QueuedRecord {
  id: string;
  event: ClientEvent;
  status: QueueStatus;
  reason: string | null;
  queuedAt: string;
}

export interface SavedSpace {
  space: ClientSpace;
  receivedAt: string;
}

export interface HeldRecords {
  programIds: string[];
  events: ClientEvent[];
  workout: WorkoutSession | null;
}

export interface LocalData {
  sessionId: string | null;
  isSignOutPending: boolean;
  saved: SavedSpace | null;
  workout: WorkoutSession | null;
  held: HeldRecords | null;
  queue: QueuedRecord[];
}

export type HeldOutcome = 'none' | 'waiting' | 'restored' | 'discarded';

export function programIdsOf(space: ClientSpace | null | undefined): string[] {
  const snapshot = space?.published?.snapshot;
  if (!snapshot) return [];
  return [...snapshot.routines.map(({ id }) => id), ...(snapshot.diet ? [snapshot.diet.id] : [])];
}

export function heldOutcome(held: HeldRecords | null, space: ClientSpace): HeldOutcome {
  if (!held) return 'none';
  const current = new Set(programIdsOf(space));
  if (held.programIds.some((id) => current.has(id))) return 'restored';
  return current.size === 0 ? 'waiting' : 'discarded';
}

export const heldCount = (held: HeldRecords | null): number =>
  held ? held.events.length + (held.workout ? 1 : 0) : 0;

export const asksDeletion = (events: readonly ClientEvent[]): boolean =>
  events.some(({ type }) => type === 'deletion-request');

export const inQueueOrder = (records: readonly QueuedRecord[]): QueuedRecord[] =>
  [...records].sort(
    (first, second) =>
      first.queuedAt.localeCompare(second.queuedAt) || first.id.localeCompare(second.id),
  );

export function mergeEvents(
  known: readonly ClientEvent[],
  queue: readonly QueuedRecord[],
): ClientEvent[] {
  const byId = new Map(known.map((event) => [event.id, event]));
  for (const { event } of inQueueOrder(queue)) if (!byId.has(event.id)) byId.set(event.id, event);
  return [...byId.values()];
}
