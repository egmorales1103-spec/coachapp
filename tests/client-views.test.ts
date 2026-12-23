import { describe, expect, test } from 'vitest';
import { deletionRequestedOn, planOffers, statusOf } from '../src/client/account/account-view';
import { exercisesFor, muscleGroups, NO_FILTER } from '../src/client/body/muscle-view';
import type { QueuedRecord } from '../src/client/data/local-records';
import { doneMealsOn, mealsOn, nextChangeAt, weekOf } from '../src/client/diet/diet-view';
import { invitationFromHash } from '../src/client/entry/invitation-address';
import {
  formatCountdown,
  formatDay,
  formatDuration,
  formatLoad,
  formatWeekdays,
  parseKilos,
} from '../src/client/format';
import { nextTraining, pendingCharges, trainingToday } from '../src/client/today/today-view';
import { estimatedMinutes, totalVolumeGrams } from '../src/client/workout/workout-history';
import type { ClientEvent } from '../src/shared/platform/client-events';
import { MUSCLES } from '../src/shared/platform/muscles';
import type { PublishedCharge } from '../src/shared/platform/snapshot';
import { addDays } from '../src/shared/rules/date';
import { dateOf, fakeHistory, fakeId, fakeSnapshot } from './support/fake-client-data';

const NOW = new Date(2026, 11, 23, 8, 0, 0);
const TODAY = dateOf(NOW);
const { snapshot } = fakeSnapshot({ now: NOW });

const planRequest = (requestedAt: Date): ClientEvent => ({
  type: 'plan-request',
  id: fakeId(7001),
  planId: 2,
  planName: 'Pareja',
  requestedAt: requestedAt.toISOString(),
});

describe('Hoy', () => {
  test('muestra el día que toca y lo quita cuando ya se entrenó', () => {
    expect(trainingToday(snapshot, [], TODAY).waiting.map(({ day }) => day.name)).toEqual([
      'Pierna y glúteo',
    ]);
    const [template] = fakeHistory({ now: NOW });
    if (template?.type !== 'workout') throw new Error('Falta el entrenamiento ficticio');
    const done = { ...template, id: fakeId(7100), performedOn: TODAY };
    const after = trainingToday(snapshot, [done], TODAY);
    expect(after.waiting).toEqual([]);
    expect(after.finished).toEqual([done]);
  });

  test('en descanso dice cuál es el próximo entrenamiento', () => {
    const resting = fakeSnapshot({ now: NOW, trainsToday: false }).snapshot;
    expect(trainingToday(resting, [], TODAY).waiting).toEqual([]);
    expect(nextTraining(resting, TODAY)).toMatchObject({
      date: addDays(TODAY, 1),
      planned: { day: { name: 'Pierna y glúteo' } },
    });
  });

  test('sin rutinas no inventa un próximo entrenamiento', () => {
    expect(nextTraining({ ...snapshot, routines: [] }, TODAY)).toBeNull();
  });
});

describe('Cobros', () => {
  const charge = (changes: Partial<PublishedCharge>): PublishedCharge => ({
    id: 1,
    membershipId: 7,
    dueOn: TODAY,
    amountCents: 2_500_000,
    currency: 'CRC',
    paidOn: null,
    ...changes,
  });

  test('vence desde el día siguiente a la fecha límite', () => {
    expect(statusOf(charge({ dueOn: TODAY }), TODAY)).toBe('pendiente');
    expect(statusOf(charge({ dueOn: addDays(TODAY, -1) }), TODAY)).toBe('vencido');
    expect(statusOf(charge({ dueOn: addDays(TODAY, -1), paidOn: TODAY }), TODAY)).toBe('pagado');
  });

  test('Hoy avisa de lo vencido y de lo que está por vencer, no de lo lejano', () => {
    const charges = [
      charge({ id: 1, dueOn: addDays(TODAY, 3) }),
      charge({ id: 2, dueOn: addDays(TODAY, -2) }),
      charge({ id: 3, dueOn: addDays(TODAY, 40) }),
      charge({ id: 4, dueOn: addDays(TODAY, -30), paidOn: addDays(TODAY, -30) }),
    ];
    const shown = pendingCharges(charges, TODAY).map(({ charge: { id }, urgency }) => [
      id,
      urgency,
    ]);
    expect(shown).toEqual([
      [2, 'vencido'],
      [1, 'pendiente'],
    ]);
  });
});

describe('Planes y datos', () => {
  test('un plan pedido queda como enviado y avisa si falta mandarlo', () => {
    const request = planRequest(NOW);
    const queued: QueuedRecord = {
      id: request.id,
      event: request,
      status: 'pending',
      reason: null,
      queuedAt: NOW.toISOString(),
    };
    const find = (queue: QueuedRecord[]) =>
      planOffers(snapshot, [request], queue, TODAY).find(({ plan }) => plan.id === 2);
    expect(find([queued])).toMatchObject({ requestedOn: TODAY, isWaitingToSend: true });
    expect(find([])).toMatchObject({ requestedOn: TODAY, isWaitingToSend: false });
  });

  test('marca el plan actual y permite pedir otra vez pasada una semana', () => {
    const old = planRequest(new Date(2026, 11, 10, 8));
    const offers = planOffers(snapshot, [old], [], TODAY);
    expect(offers.map(({ isCurrent }) => isCurrent)).toEqual([true, false, false]);
    expect(offers[1]?.requestedOn).toBeNull();
  });

  test('recuerda cuándo se pidió el borrado', () => {
    expect(deletionRequestedOn([])).toBeNull();
    const event: ClientEvent = {
      type: 'deletion-request',
      id: fakeId(7002),
      requestedAt: NOW.toISOString(),
    };
    expect(deletionRequestedOn([event])).toBe(TODAY);
  });
});

describe('Dieta', () => {
  test('ordena por hora y respeta los días de cada comida', () => {
    const names = (offset: number) =>
      mealsOn(snapshot.diet, addDays(TODAY, offset)).map(({ name }) => name);
    expect(names(0)).toEqual([
      'Desayuno',
      'Merienda de la mañana',
      'Almuerzo',
      'Antes de entrenar',
      'Cena',
    ]);
    expect(names(1)).not.toContain('Antes de entrenar');
  });

  test('si una comida no tiene hora conserva el orden del coach', () => {
    if (!snapshot.diet) throw new Error('Falta la dieta ficticia');
    const [breakfast, snack] = snapshot.diet.body.meals;
    if (!breakfast || !snack) throw new Error('Faltan comidas ficticias');
    const meals = [{ ...snack, time: null }, breakfast];
    const diet = { ...snapshot.diet, body: { guidance: '', meals } };
    expect(mealsOn(diet, TODAY).map(({ name }) => name)).toEqual([snack.name, breakfast.name]);
  });

  test('manda la última marca aunque llegue desordenada', () => {
    const check = (id: number, isDone: boolean, minute: number): ClientEvent => ({
      type: 'meal-check',
      id: fakeId(id),
      dietId: fakeId(3),
      mealId: fakeId(31),
      mealName: 'Desayuno',
      checkedOn: TODAY,
      isDone,
      changedAt: new Date(2026, 11, 23, 7, minute).toISOString(),
    });
    expect(doneMealsOn([check(2, false, 5), check(1, true, 1)], TODAY).size).toBe(0);
    expect(doneMealsOn([check(2, true, 5), check(1, false, 1)], TODAY).size).toBe(1);
    expect(doneMealsOn([check(1, true, 1)], addDays(TODAY, 1)).size).toBe(0);
  });

  test('con el reloj atrasado el último toque sigue siendo el que vale', () => {
    const first = check(1, true, 5);
    if (first.type !== 'meal-check') throw new Error('Falta la marca ficticia');
    const { mealId, checkedOn: date, changedAt } = first;
    const late = new Date(Date.parse(changedAt) - 3_600_000);
    const next = nextChangeAt([first], { mealId, date, now: late });
    expect(Date.parse(next)).toBe(Date.parse(changedAt) + 1);
    expect(
      doneMealsOn([{ ...first, id: fakeId(2), isDone: false, changedAt: next }, first], date).size,
    ).toBe(0);
    expect(nextChangeAt([first], { mealId: fakeId(99), date, now: late })).toBe(late.toISOString());
    const ahead = new Date(Date.parse(changedAt) + 60_000);
    expect(nextChangeAt([first], { mealId, date, now: ahead })).toBe(ahead.toISOString());
  });

  test('la semana empieza el lunes', () => {
    expect(weekOf(TODAY)).toHaveLength(7);
    expect(weekOf(TODAY)[0]).toBe('2026-12-21');
  });
});

describe('Cuerpo sin 3D', () => {
  test('la lista cubre todos los músculos', () => {
    const listed = muscleGroups(NO_FILTER).flatMap(({ muscles }) => muscles);
    expect(listed.map(({ muscle }) => muscle.id).sort()).toEqual(
      MUSCLES.map(({ id }) => id).sort(),
    );
  });

  test('los filtros de equipo y nivel se combinan', () => {
    const found = exercisesFor('pectoralis-major', { equipment: 'bodyweight', level: 'beginner' });
    expect(found.map(({ id }) => id)).toEqual(['flexion']);
  });
});

describe('Enlace de invitación', () => {
  test.each([
    ['#codigo=ABCD-EFGH-JKMN-PQRS', 'ABCD-EFGH-JKMN-PQRS'],
    ['#codigo=ABCD%20EFGH', 'ABCD EFGH'],
    ['#codigo=%E0%A4%A', '%E0%A4%A'],
    ['#codigo=', null],
    ['#/hoy', null],
    ['', null],
  ])('lee %s', (hash, code) => {
    expect(invitationFromHash(hash)).toBe(code);
  });
});

describe('Formatos', () => {
  test('fechas cercanas con palabras', () => {
    expect(formatDay(TODAY, TODAY)).toBe('hoy');
    expect(formatDay(addDays(TODAY, -1), TODAY)).toBe('ayer');
    expect(formatDay(addDays(TODAY, 1), TODAY)).toBe('mañana');
  });

  test('cronómetro, duración y pesos', () => {
    expect(formatCountdown(61_001)).toBe('1:02');
    expect(formatCountdown(-5)).toBe('0:00');
    expect(formatDuration(3_900_000)).toBe('1 h 5 min');
    expect(formatLoad(42_500)).toBe('42,5 kg');
    expect(formatLoad(null)).toBe('sin peso');
    expect(parseKilos('42,5')).toBe(42_500);
    expect(parseKilos('mucho')).toBeNull();
    expect(formatWeekdays([1, 3, 5])).toBe('Lunes, miércoles y viernes');
  });

  test('volumen y duración estimada', () => {
    const [workout] = fakeHistory({ now: NOW });
    if (workout?.type !== 'workout') throw new Error('Falta el entrenamiento ficticio');
    expect(totalVolumeGrams(workout.sets.slice(0, 1))).toBe(400_000);
    expect(estimatedMinutes([])).toBe(5);
  });
});
