import { describe, expect, test } from 'vitest';
import { referencesFor } from '../src/client/workout/workout-history';
import {
  applyWorkoutAction,
  currentEntry,
  entryStatus,
  loadFromHint,
  stageOf,
  startWorkout,
  toWorkoutEvent,
  type WorkoutAction,
  type WorkoutSession,
} from '../src/client/workout/workout-session';
import { parseClientEvent } from '../src/shared/platform/client-events';
import { dateOf, fakeHistory, fakeId, fakeSnapshot } from './support/fake-client-data';

const NOW = new Date(2026, 11, 23, 17, 0, 0);
const AT = NOW.getTime();

function newSession(withHistory = false): WorkoutSession {
  const routine = fakeSnapshot({ now: NOW }).snapshot.routines[0];
  const day = routine?.body.days[0];
  if (!routine || !day) throw new Error('Faltan los datos ficticios');
  const events = withHistory ? fakeHistory({ now: NOW }) : [];
  return startWorkout({
    id: fakeId(5000),
    routine,
    day,
    now: NOW,
    today: dateOf(NOW),
    references: referencesFor(day.exercises, events),
  });
}

const apply = (session: WorkoutSession, ...actions: WorkoutAction[]): WorkoutSession =>
  actions.reduce(applyWorkoutAction, session);

const logSet: WorkoutAction = { type: 'log-set', now: AT };

function complete(session: WorkoutSession): WorkoutSession {
  let current = session;
  while (stageOf(current) !== 'summary') current = apply(current, logSet);
  return current;
}

describe('entrenamiento: valores sugeridos', () => {
  test('sin historial usa las repeticiones máximas y el peso de la indicación', () => {
    expect(newSession().draft).toEqual({ reps: 10, loadGrams: 40_000 });
  });

  test('con historial propone lo que hizo la vez pasada en esa misma serie', () => {
    const session = newSession(true);
    expect(session.draft).toEqual({ reps: 10, loadGrams: 40_000 });
    expect(session.references[fakeId(101)]?.map(({ reps }) => reps)).toEqual([10, 10, 9, 9]);
  });

  test('la serie siguiente repite el peso recién registrado', () => {
    const session = apply(
      newSession(true),
      { type: 'change-draft', draft: { reps: 8, loadGrams: 42_500 } },
      logSet,
    );
    expect(session.draft).toEqual({ reps: 8, loadGrams: 42_500 });
  });

  test.each([
    ['Empezá con 40 kg', 40_000],
    ['22,5 kilos', 22_500],
    ['  40 KG. ', 40_000],
    ['Comenzá con 12.5 kg', 12_500],
    ['RPE 8', null],
    ['30 a 35 kg', null],
    ['30-35 kg', null],
    ['Agregá 5 kg', null],
    ['5 kg más que la vez pasada', null],
    ['Empezá con 40 kg y subí', null],
    ['Máximo 40 kg', null],
    ['10 kg por lado', null],
    ['1.250 kg', null],
    ['0 kg', null],
    ['', null],
  ])('lee el peso de «%s»', (hint, grams) => {
    expect(loadFromHint(hint)).toBe(grams);
  });

  test('no deja bajar de cero ni pasar del máximo permitido', () => {
    const session = apply(newSession(), {
      type: 'change-draft',
      draft: { reps: -4, loadGrams: 9_999_999_999 },
    });
    expect(session.draft.reps).toBe(0);
    expect(parseClientEvent(toWorkoutEvent(apply(session, logSet), NOW)).ok).toBe(true);
  });
});

describe('entrenamiento: descanso', () => {
  test('empieza solo al registrar y guarda la hora absoluta en que termina', () => {
    const session = apply(newSession(), logSet);
    expect(stageOf(session)).toBe('rest');
    expect(session.rest).toEqual({ endsAt: AT + 120_000, totalMs: 120_000 });
  });

  test('suma y resta tiempo sin terminar en el pasado', () => {
    const resting = apply(newSession(), logSet);
    const longer = apply(resting, { type: 'extend-rest', seconds: 15, now: AT + 60_000 });
    expect(longer.rest?.endsAt).toBe(AT + 135_000);
    const shorter = apply(resting, { type: 'extend-rest', seconds: -15, now: AT + 119_000 });
    expect(shorter.rest?.endsAt).toBe(AT + 119_000);
  });

  test('saltar el descanso pasa a la serie siguiente', () => {
    const session = apply(newSession(), logSet, { type: 'finish-rest' });
    expect(stageOf(session)).toBe('set');
    expect(currentEntry(session).id).toBe(fakeId(101));
  });
});

describe('entrenamiento: deshacer, saltar y terminar', () => {
  test('deshacer quita la última serie y devuelve sus valores para corregir', () => {
    const logged = apply(newSession(), { type: 'change-draft', draft: { reps: 7 } }, logSet);
    const undone = apply(logged, { type: 'undo' });
    expect(undone.sets).toEqual([]);
    expect(undone.rest).toBeNull();
    expect(undone.draft.reps).toBe(7);
  });

  test('deshacer sin nada registrado no cambia nada', () => {
    const session = newSession();
    expect(apply(session, { type: 'undo' })).toBe(session);
  });

  test('un ejercicio saltado se puede retomar', () => {
    const skipped = apply(newSession(), { type: 'skip-exercise' });
    const [first] = skipped.entries;
    if (!first) throw new Error('Falta el ejercicio');
    expect(entryStatus(skipped, first)).toBe('skipped');
    expect(currentEntry(skipped).id).toBe(fakeId(102));
    const resumed = apply(skipped, { type: 'go-to', entryId: first.id });
    expect(entryStatus(resumed, first)).toBe('current');
  });

  test('al completar todas las series llega el resumen sin un descanso de más', () => {
    const session = complete(newSession());
    expect(session.sets).toHaveLength(16);
    expect(session.rest).toBeNull();
    expect(apply(session, logSet)).toBe(session);
  });

  test('terminar antes conserva lo hecho y se puede seguir', () => {
    const ended = apply(newSession(), logSet, { type: 'end-early' });
    expect(stageOf(ended)).toBe('summary');
    expect(stageOf(apply(ended, { type: 'resume' }))).toBe('set');
  });

  test('ninguna acción modifica la sesión anterior', () => {
    const session = newSession();
    const copy = structuredClone(session);
    complete(session);
    expect(session).toEqual(copy);
  });
});

describe('entrenamiento: registro que se envía', () => {
  test('cumple el contrato y termina con la última serie', () => {
    const session = complete(newSession());
    const event = toWorkoutEvent(session, new Date(AT + 3_600_000));
    expect(parseClientEvent(event)).toEqual({ ok: true, value: event });
    expect(event.finishedAt).toBe(NOW.toISOString());
    expect(event.plannedSets).toBe(16);
  });

  test('si el reloj del celular retrocede no termina antes de empezar', () => {
    const session = apply(newSession(), { type: 'log-set', now: AT - 60_000 });
    expect(toWorkoutEvent(session, NOW).finishedAt).toBe(session.startedAt);
  });
});
