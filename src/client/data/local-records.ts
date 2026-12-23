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
  spaceId: string | null;
  events: ClientEvent[];
  workout: WorkoutSession | null;
}

export interface LocalData {
  sessionId: string | null;
  spaceId: string | null;
  isSignOutPending: boolean;
  saved: SavedSpace | null;
  deletionRequest: ClientEvent | null;
  workout: WorkoutSession | null;
  held: HeldRecords[];
  queue: QueuedRecord[];
}

export const EMPTY_DATA: LocalData = {
  sessionId: null,
  spaceId: null,
  isSignOutPending: false,
  saved: null,
  deletionRequest: null,
  workout: null,
  held: [],
  queue: [],
};

export const heldCount = (held: readonly HeldRecords[]): number =>
  held.reduce((total, { events, workout }) => total + events.length + (workout ? 1 : 0), 0);

export const unmatchedHeld = ({ held, spaceId }: LocalData): HeldRecords[] =>
  spaceId === null ? [] : held.filter((records) => records.spaceId !== spaceId);

export const knownEventsOf = ({ saved, deletionRequest }: LocalData): ClientEvent[] => {
  const events = saved?.space.events ?? [];
  const isMissing = deletionRequest && !events.some(({ id }) => id === deletionRequest.id);
  return isMissing ? [...events, deletionRequest] : events;
};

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
