import { EVENTS_BATCH_BYTES } from '../../shared/platform/api';
import { type ClientEvent, EVENT_LIMITS } from '../../shared/platform/client-events';
import { type ApiFailureOutcome, type ClientApi, STORAGE_FULL_STATUS } from './client-api';

const PERMANENT_STATUSES: readonly number[] = [400, 413, 422];
const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 300_000;

export const MAX_AUTOMATIC_ATTEMPTS = 8;

export function retryDelay(attempt: number, random: () => number = Math.random): number {
  const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return Math.round(delay * (0.75 + random() * 0.5));
}

const encoder = new TextEncoder();
const sizeOf = (events: readonly ClientEvent[]): number =>
  encoder.encode(JSON.stringify({ events })).length;

export function splitInBatches(events: readonly ClientEvent[]): ClientEvent[][] {
  const batches: ClientEvent[][] = [];
  let batch: ClientEvent[] = [];
  let batchBytes = 0;
  for (const event of events) {
    const eventBytes = sizeOf([event]);
    const isFull =
      batch.length === EVENT_LIMITS.batch || batchBytes + eventBytes > EVENTS_BATCH_BYTES;
    if (batch.length > 0 && isFull) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(event);
    batchBytes += eventBytes;
  }
  return batch.length > 0 ? [...batches, batch] : batches;
}

export type SendResult =
  | 'sent'
  | 'incomplete'
  | 'storage-full'
  | Exclude<ApiFailureOutcome['kind'], 'rejected'>;

export interface QueueSender {
  events: readonly ClientEvent[];
  spaceId: string;
  api: Pick<ClientApi, 'sendEvents'>;
  acknowledge: (ids: string[]) => Promise<void>;
  reject: (id: string, reason: string) => Promise<void>;
}

export async function sendQueue(sender: QueueSender): Promise<SendResult> {
  const waiting = splitInBatches(sender.events);
  let result: SendResult = 'sent';
  for (let batch = waiting.shift(); batch; batch = waiting.shift()) {
    const outcome = await sender.api.sendEvents(batch, sender.spaceId);
    if (outcome.kind === 'ok') {
      const accepted = new Set(outcome.value.accepted);
      const confirmed = batch.filter(({ id }) => accepted.has(id)).map(({ id }) => id);
      if (confirmed.length > 0) await sender.acknowledge(confirmed);
      if (confirmed.length < batch.length && result === 'sent') result = 'incomplete';
      continue;
    }
    if (outcome.kind !== 'rejected') return outcome.kind;
    if (outcome.status === STORAGE_FULL_STATUS) {
      result = 'storage-full';
      continue;
    }
    if (!PERMANENT_STATUSES.includes(outcome.status)) return 'unavailable';
    const [first] = batch;
    if (batch.length === 1 && first) {
      await sender.reject(first.id, outcome.message);
      continue;
    }
    const middle = Math.ceil(batch.length / 2);
    waiting.unshift(batch.slice(0, middle), batch.slice(middle));
  }
  return result;
}
