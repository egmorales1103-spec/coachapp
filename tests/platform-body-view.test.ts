import { describe, expect, test } from 'vitest';
import {
  exercisesForMuscle,
  musclesByGroup,
  prescriptionFor,
  routineWithExercise,
} from '../src/renderer/src/platform/body/body-view';
import { copyName, moveItem, readWholeNumber } from '../src/renderer/src/platform/shared/form-view';
import {
  deadlineLabel,
  durationLabel,
  elapsedLabel,
} from '../src/renderer/src/platform/shared/time-view';
import { toggleWeekday, weekdaysLabel } from '../src/renderer/src/platform/shared/weekdays-view';
import { MUSCLES } from '../src/shared/platform/muscles';
import { PROGRAM_LIMITS } from '../src/shared/platform/programs';

const FILLED = { sets: '3', repsMin: '8', repsMax: '10', rest: '90' };
const DAY_ID = '00000000-0000-4000-8000-000000000001';
const emptyRoutine = {
  name: 'Fuerza',
  body: { days: [{ id: DAY_ID, name: 'Día 1', weekdays: [], exercises: [] }] },
};

describe('explorar el cuerpo', () => {
  test('todos los músculos aparecen una vez', () => {
    const listed = musclesByGroup().flatMap(({ muscles }) => muscles.map(({ id }) => id));
    expect(listed.sort()).toEqual(MUSCLES.map(({ id }) => id).sort());
  });

  test('separa el músculo principal del que solo apoya', () => {
    const roles = new Map(
      exercisesForMuscle('latissimus-dorsi', '', '').map(({ exercise, role }) => [
        exercise.id,
        role,
      ]),
    );
    expect(roles.get('dominada')).toBe('primary');
    expect(roles.get('peso-muerto-rumano')).toBe('secondary');
    expect(exercisesForMuscle(null, '', '').every(({ role }) => role === null)).toBe(true);
  });
});

describe('agregar a una rutina', () => {
  test('agrega al día elegido y propone lo mismo para el siguiente', () => {
    const added = routineWithExercise(emptyRoutine, DAY_ID, 'dominada', FILLED);
    if (!added.ok || added.draft.kind !== 'routine') throw new Error('Debió agregarse');
    expect(added.draft.body.days[0]?.exercises[0]).toMatchObject({
      exerciseId: 'dominada',
      sets: 3,
    });
    expect(prescriptionFor(added.draft, DAY_ID)).toEqual(FILLED);
  });

  test('no agrega con números inválidos ni en un día que no existe', () => {
    expect(
      routineWithExercise(emptyRoutine, DAY_ID, 'dominada', { ...FILLED, sets: '' }),
    ).toMatchObject({ ok: false, message: null });
    expect(routineWithExercise(emptyRoutine, 'otro', 'dominada', FILLED)).toMatchObject({
      ok: false,
      errors: {},
    });
  });
});

describe('piezas comunes', () => {
  const now = new Date(2026, 11, 14, 10, 0);

  test('nombra los días de la semana', () => {
    expect(weekdaysLabel([], 'Sin día fijo')).toBe('Sin día fijo');
    expect(weekdaysLabel([1, 2, 3, 4, 5], '')).toBe('Lunes a viernes');
    expect(weekdaysLabel([1, 4], '')).toBe('Lun, jue');
    expect(toggleWeekday(toggleWeekday([5], 1), 5)).toEqual([1]);
  });

  test('describe momentos cercanos con palabras', () => {
    expect(elapsedLabel(new Date(2026, 11, 14, 9, 59, 40).toISOString(), now)).toBe(
      'hace un momento',
    );
    expect(elapsedLabel(new Date(2026, 11, 13, 20, 5).toISOString(), now)).toBe('ayer a las 20:05');
    expect(deadlineLabel(new Date(2026, 11, 15, 9, 0).toISOString(), now)).toBe(
      'mañana a las 09:00',
    );
    expect(durationLabel('2026-12-14T10:00:00Z', '2026-12-14T11:05:00Z')).toBe('1 h 5 min');
  });

  test('el nombre de una copia respeta el largo máximo', () => {
    expect(copyName('a'.repeat(200))).toHaveLength(PROGRAM_LIMITS.name);
  });

  test('mover fuera de rango no cambia nada y los números son enteros', () => {
    expect(moveItem(['a', 'b'], 0, 2)).toEqual(['a', 'b']);
    expect([readWholeNumber(' 8 ', 1, 10), readWholeNumber('-1', 0, 10)]).toEqual([8, null]);
  });
});
