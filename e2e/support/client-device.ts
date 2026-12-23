import { randomUUID } from 'node:crypto';
import {
  CLIENT_API,
  type ClientSpace,
  CONSENT_VERSION,
  type RedeemAccepted,
  SPACE_HEADER,
} from '../../src/shared/platform/api';
import type { ClientEvent, WorkoutEvent } from '../../src/shared/platform/client-events';
import type { ClientSnapshot, PublishedDiet } from '../../src/shared/platform/snapshot';
import { addDays, type IsoDate, makeDate } from '../../src/shared/rules/date';

const MINUTE_MS = 60_000;

const today = (): IsoDate => {
  const now = new Date();
  return makeDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * MINUTE_MS).toISOString();

export class ClientDevice {
  #cookie = '';
  #spaceId = '';

  constructor(private readonly serverUrl: string) {}

  async #call(path: string, body?: unknown): Promise<Response> {
    const response = await fetch(new URL(path, this.serverUrl), {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: new URL(this.serverUrl).origin,
        Cookie: this.#cookie,
        ...(this.#spaceId && { [SPACE_HEADER]: this.#spaceId }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const [cookie] = response.headers.getSetCookie();
    if (cookie) this.#cookie = cookie.split(';')[0] ?? '';
    return response;
  }

  async #require(path: string, body?: unknown): Promise<Response> {
    const response = await this.#call(path, body);
    if (!response.ok) throw new Error(`${path} respondió ${response.status}`);
    return response;
  }

  async join(code: string): Promise<void> {
    this.#spaceId = '';
    const accepted = await this.#require(CLIENT_API.redeem, { code });
    this.#spaceId = ((await accepted.json()) as RedeemAccepted).spaceId;
    await this.#require(CLIENT_API.consent, { version: CONSENT_VERSION });
  }

  async statusOfMySpace(): Promise<number> {
    return (await this.#call(CLIENT_API.me)).status;
  }

  async readSnapshot(): Promise<ClientSnapshot> {
    const space = (await (await this.#require(CLIENT_API.me)).json()) as ClientSpace;
    if (space.published === null) throw new Error('El coach todavía no publicó');
    return space.published.snapshot;
  }

  async send(events: readonly ClientEvent[]): Promise<void> {
    await this.#require(CLIENT_API.events, { events });
  }
}

export function workoutOf(snapshot: ClientSnapshot, missingSets: number): WorkoutEvent {
  const [routine] = snapshot.routines;
  const day = routine?.body.days[0];
  if (!routine || !day) throw new Error('Lo publicado no tiene una rutina con días');
  const planned = day.exercises.flatMap((exercise) =>
    Array.from({ length: exercise.sets }, (_, index) => ({
      entryId: exercise.id,
      exerciseId: exercise.exerciseId,
      setNumber: index + 1,
      reps: exercise.repsMax,
      loadGrams: 32_500,
      doneAt: minutesAgo(10),
    })),
  );
  return {
    type: 'workout',
    id: randomUUID(),
    routineId: routine.id,
    routineName: routine.name,
    dayId: day.id,
    dayName: day.name,
    performedOn: today(),
    startedAt: minutesAgo(45),
    finishedAt: minutesAgo(5),
    plannedSets: planned.length,
    sets: planned.slice(0, planned.length - missingSets),
  };
}

export const mealCheckOf = ({ id, body }: PublishedDiet, daysAgo = 0): ClientEvent => {
  const [meal] = body.meals;
  if (!meal) throw new Error('La dieta publicada no tiene comidas');
  return {
    type: 'meal-check',
    id: randomUUID(),
    dietId: id,
    mealId: meal.id,
    mealName: meal.name,
    checkedOn: addDays(today(), -daysAgo),
    isDone: true,
    changedAt: minutesAgo(3),
  };
};

export const deletionRequest = (): ClientEvent => ({
  type: 'deletion-request',
  id: randomUUID(),
  requestedAt: minutesAgo(1),
});

export const planRequestOf = ({ plans }: ClientSnapshot): ClientEvent => {
  const [plan] = plans;
  if (!plan) throw new Error('Lo publicado no tiene planes');
  return {
    type: 'plan-request',
    id: randomUUID(),
    planId: plan.id,
    planName: plan.name,
    requestedAt: minutesAgo(2),
  };
};
