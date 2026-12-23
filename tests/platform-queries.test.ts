import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppDatabase } from '../src/main/db/open';
import type { PlatformContext } from '../src/main/platform/context';
import { saveEventsPage } from '../src/main/platform/download';
import { updateProgramHandler } from '../src/main/platform/programs';
import { publishClientHandler } from '../src/main/platform/publication';
import {
  getClientSpaceHandler,
  getPlatformActivityHandler,
  resolvePlanRequestHandler,
} from '../src/main/platform/queries';
import { saveEnrollment } from '../src/main/platform/settings';
import type { Program } from '../src/shared/platform/coach-ipc';
import {
  addClients,
  type Clients,
  clientUid,
  codeOf,
  dietDraft,
  enabledContext,
  giveDiet,
  NOW,
  planRequestEvent,
  TODAY,
  unwrap,
  workoutEvent,
} from './support/platform-fixtures';
import { openTestDatabase } from './support/test-database';

let db: AppDatabase;
let context: PlatformContext;
let clients: Clients;
let sequence: number;

const spaceOf = (contactId: number, at = context) =>
  unwrap(getClientSpaceHandler(at, { contactId }));

const receive = (contactId: number, ...events: unknown[]) => {
  const clientId = clientUid(db, contactId);
  saveEventsPage(
    context,
    events.map((event) => {
      sequence += 1;
      return { sequence, clientId, event };
    }),
  );
};

const check = (diet: Program, meal: number, isDone: boolean, changedAt: string, on = TODAY) => ({
  type: 'meal-check',
  id: randomUUID(),
  dietId: diet.uid,
  mealId: diet.kind === 'diet' ? diet.body.meals[meal]?.id : '',
  mealName: 'Comida',
  checkedOn: on,
  isDone,
  changedAt,
});

beforeEach(() => {
  db = openTestDatabase();
  clients = addClients(db);
  context = enabledContext(db);
  saveEnrollment(db, 'http://127.0.0.1:4310', 'token-ficticio-de-prueba');
  sequence = 0;
});

afterEach(() => {
  db.close();
});

describe('cumplimiento de comidas', () => {
  it('da 14 días y manda el último cambio, aunque lleguen en desorden', () => {
    const diet = giveDiet(context, clients.ana);
    unwrap(publishClientHandler(context, { contactId: clients.ana }));
    receive(
      clients.ana,
      check(diet, 0, true, '2026-12-23T14:00:00.000Z'),
      check(diet, 1, true, '2026-12-23T15:00:00.000Z'),
      check(diet, 1, false, '2026-12-23T16:00:00.000Z'),
      check(diet, 0, false, '2026-12-23T13:00:00.000Z'),
      check(diet, 0, true, '2026-12-22T13:00:00.000Z', '2026-12-22'),
      check(diet, 0, true, '2026-12-01T13:00:00.000Z', '2026-12-01'),
    );
    const { meals } = spaceOf(clients.ana);
    expect(meals).toHaveLength(14);
    expect(meals[0]).toEqual({ date: '2026-12-10', done: 0, planned: 0 });
    expect(meals.slice(-2)).toEqual([
      { date: '2026-12-22', done: 1, planned: 1 },
      { date: TODAY, done: 1, planned: 2 },
    ]);
  });

  it('cada día se compara con la dieta que el cliente tenía, no con el borrador ni con la nueva', () => {
    const first = giveDiet(context, clients.ana, 'Primera');
    unwrap(publishClientHandler(context, { contactId: clients.ana }));
    receive(clients.ana, check(first, 0, true, '2026-12-23T13:00:00.000Z'));
    unwrap(updateProgramHandler(context, { ...dietDraft('Borrador'), id: first.id }));
    expect(spaceOf(clients.ana).meals.at(-1)).toEqual({ date: TODAY, done: 1, planned: 2 });
    const tomorrow = { ...context, now: () => new Date('2026-12-24T18:00:00.000Z') };
    expect(spaceOf(clients.ana, tomorrow).meals.at(-1)).toEqual({
      date: '2026-12-24',
      done: 0,
      planned: 1,
    });
  });

  it('una comida que no es de ninguna dieta conocida no cuenta', () => {
    const diet = giveDiet(context, clients.ana);
    unwrap(publishClientHandler(context, { contactId: clients.ana }));
    receive(clients.ana, {
      ...check(diet, 0, true, '2026-12-23T13:00:00.000Z'),
      dietId: randomUUID(),
    });
    expect(spaceOf(clients.ana).meals.at(-1)).toEqual({ date: TODAY, done: 0, planned: 2 });
  });
});

describe('actividad y pedidos', () => {
  it('junta a todos los clientes, lo más reciente primero, y resolver es idempotente', () => {
    giveDiet(context, clients.ana);
    giveDiet(context, clients.beto);
    unwrap(publishClientHandler(context, { contactId: clients.ana }));
    unwrap(publishClientHandler(context, { contactId: clients.beto }));
    const old = workoutEvent({ finishedAt: '2026-12-23T16:30:00.000Z' });
    const recent = workoutEvent();
    const request = planRequestEvent();
    receive(clients.ana, recent, request);
    receive(clients.beto, old);
    const activity = unwrap(getPlatformActivityHandler(context));
    expect(activity.workouts.map(({ uid, contactName }) => [uid, contactName])).toEqual([
      [recent.id, 'Ana Ficticia'],
      [old.id, 'Beto Ficticio'],
    ]);
    expect(activity.planRequests).toEqual([
      {
        uid: request.id,
        contactId: clients.ana,
        contactName: 'Ana Ficticia',
        planName: 'Mensual',
        requestedAt: '2026-12-23T17:30:00.000Z',
        resolvedAt: null,
      },
    ]);
    unwrap(resolvePlanRequestHandler(context, { uid: request.id }));
    const later = { ...context, now: () => new Date('2027-01-01T00:00:00.000Z') };
    const space = unwrap(resolvePlanRequestHandler(later, { uid: request.id }));
    expect(space.planRequests[0]?.resolvedAt).toBe(NOW);
    expect(codeOf(resolvePlanRequestHandler(context, { uid: recent.id }))).toBe(
      'plan-request-not-found',
    );
    expect(codeOf(resolvePlanRequestHandler(context, { uid: 1 }))).toBe('id-invalid');
  });

  it('un contacto sin acceso se consulta sin crear nada', () => {
    expect(spaceOf(clients.ana)).toMatchObject({
      access: 'not-invited',
      hasUnpublishedChanges: false,
      workouts: [],
    });
    expect(db.prepare('SELECT COUNT(*) FROM client_access').pluck().get()).toBe(0);
    expect(codeOf(getClientSpaceHandler(context, { contactId: 99 }))).toBe('contact-not-found');
  });
});
