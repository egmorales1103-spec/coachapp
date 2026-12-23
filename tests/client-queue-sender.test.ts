import { describe, expect, test } from 'vitest';
import type { ApiOutcome } from '../src/client/data/client-api';
import { retryDelay, sendQueue, splitInBatches } from '../src/client/data/queue-sender';
import { EVENTS_BATCH_BYTES, type EventsAccepted } from '../src/shared/platform/api';
import { type ClientEvent, EVENT_LIMITS } from '../src/shared/platform/client-events';
import { fakeHistory, fakeId } from './support/fake-client-data';

const check = (number: number): ClientEvent => ({
  type: 'deletion-request',
  id: fakeId(number),
  requestedAt: '2026-12-23T14:00:00.000Z',
});
const checks = (count: number): ClientEvent[] => Array.from({ length: count }, (_, i) => check(i));

function bigWorkout(number: number): ClientEvent {
  const [workout] = fakeHistory({ now: new Date(2026, 11, 23) });
  const [set] = workout?.type === 'workout' ? workout.sets : [];
  if (workout?.type !== 'workout' || !set) throw new Error('Falta el entrenamiento ficticio');
  const sets = Array.from({ length: EVENT_LIMITS.setsPerWorkout }, () => set);
  return { ...workout, id: fakeId(number), sets };
}

function run(events: ClientEvent[], answer: (batch: ClientEvent[]) => ApiOutcome<EventsAccepted>) {
  const acknowledged: string[] = [];
  const rejected: string[] = [];
  let requests = 0;
  const result = sendQueue({
    spaceId: 'a'.repeat(64),
    events,
    api: {
      sendEvents: async (batch) => {
        requests += 1;
        return answer([...batch]);
      },
    },
    acknowledge: async (ids) => {
      acknowledged.push(...ids);
    },
    reject: async (id) => {
      rejected.push(id);
    },
  });
  return result.then((value) => ({ value, acknowledged, rejected, requests }));
}

const accept = (batch: ClientEvent[]): ApiOutcome<EventsAccepted> => ({
  kind: 'ok',
  value: { accepted: batch.map(({ id }) => id) },
});

describe('lotes', () => {
  test('corta por cantidad', () => {
    expect(splitInBatches(checks(101)).map(({ length }) => length)).toEqual([50, 50, 1]);
    expect(splitInBatches([])).toEqual([]);
  });

  test('corta por tamaño sin perder ni repetir', () => {
    const events = Array.from({ length: 40 }, (_, i) => bigWorkout(i));
    const batches = splitInBatches(events);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat()).toEqual(events);
    for (const batch of batches) {
      const bytes = new TextEncoder().encode(JSON.stringify({ events: batch })).length;
      expect(bytes).toBeLessThanOrEqual(EVENTS_BATCH_BYTES);
    }
  });
});

describe('envío', () => {
  test('aísla el registro malo y envía el resto', async () => {
    const bad = fakeId(37);
    const outcome = await run(checks(50), (batch) =>
      batch.some(({ id }) => id === bad)
        ? { kind: 'rejected', status: 400, code: 'x', message: 'No es válido' }
        : accept(batch),
    );
    expect(outcome.rejected).toEqual([bad]);
    expect(outcome.acknowledged).toHaveLength(49);
    expect(outcome.requests).toBeLessThan(15);
  });

  test('solo quita lo que el servidor confirma', async () => {
    const outcome = await run(checks(2), () => ({
      kind: 'ok',
      value: { accepted: [fakeId(0), fakeId(99)] },
    }));
    expect(outcome).toMatchObject({ value: 'incomplete', acknowledged: [fakeId(0)] });
  });

  test.each([
    [{ kind: 'unavailable', cause: 'network' } as const, 'unavailable'],
    [{ kind: 'unauthorized' } as const, 'unauthorized'],
    [{ kind: 'rejected', status: 403, code: 'x', message: '' } as const, 'unavailable'],
  ])('se detiene sin descartar nada ante %o', async (answer, value) => {
    const outcome = await run(checks(60), () => answer);
    expect(outcome).toEqual({ value, acknowledged: [], rejected: [], requests: 1 });
  });
});

test('la espera crece y tiene tope', () => {
  const middle = () => 0.5;
  expect([0, 1, 2, 3].map((attempt) => retryDelay(attempt, middle))).toEqual([
    2_000, 4_000, 8_000, 16_000,
  ]);
  expect(retryDelay(40, middle)).toBe(300_000);
});
