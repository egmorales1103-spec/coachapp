import { describe, expect, test } from 'vitest';
import {
  EMPTY_LIBRARY_QUERY,
  isLibraryFiltered,
  searchLibrary,
} from '../src/renderer/src/platform/routines/exercise-library-view';
import {
  addDay,
  addExercise,
  canAddDay,
  checkPrescription,
  checkRoutine,
  dayHasError,
  dayOfError,
  duplicateDay,
  duplicateExercise,
  emptyRoutineForm,
  moveDay,
  moveExercise,
  type RoutineForm,
  removeDay,
  removeExercise,
  restoreRemoval,
  routineFormFrom,
  setsOfDay,
  updateExercise,
  workedGroups,
} from '../src/renderer/src/platform/routines/routine-view';
import { PROGRAM_LIMITS } from '../src/shared/platform/programs';

const FILLED = { sets: '3', repsMin: '8', repsMax: '10', rest: '90' };

function routineWithTwoExercises(): RoutineForm {
  const form = { ...emptyRoutineForm(), name: 'Fuerza' };
  const dayId = firstDay(form).id;
  return addExercise(addExercise(form, dayId, 'press-banca', FILLED), dayId, 'dominada');
}

function firstDay(form: RoutineForm) {
  const [day] = form.days;
  if (!day) throw new Error('La rutina de prueba no tiene días');
  return day;
}

const exerciseIds = (form: RoutineForm) =>
  firstDay(form).exercises.map((entry) => entry.exerciseId);

describe('armar una rutina', () => {
  test('el primer ejercicio queda en blanco y los siguientes copian al anterior', () => {
    const blank = emptyRoutineForm();
    const [first] = firstDay(addExercise(blank, firstDay(blank).id, 'press-banca')).exercises;
    expect(first).toMatchObject({ sets: '', repsMin: '', repsMax: '', rest: '' });
    expect(firstDay(routineWithTwoExercises()).exercises[1]).toMatchObject(FILLED);
  });

  test('una rutina no pasa del máximo de días', () => {
    let form = emptyRoutineForm();
    for (let count = 0; count < 12; count += 1) form = addDay(form);
    expect(form.days).toHaveLength(PROGRAM_LIMITS.days);
    expect(canAddDay(form)).toBe(false);
    expect(duplicateDay(form, firstDay(form).id).days).toHaveLength(PROGRAM_LIMITS.days);
  });

  test('duplicar un día copia los ejercicios con identificadores nuevos y sin días fijos', () => {
    const form = routineWithTwoExercises();
    const [source, copy] = duplicateDay(form, firstDay(form).id).days;
    expect(copy?.name).toBe('Día 1 (copia)');
    expect(copy?.weekdays).toEqual([]);
    expect(copy?.exercises.map(({ exerciseId }) => exerciseId)).toEqual(exerciseIds(form));
    expect(copy?.exercises[0]?.id).not.toBe(source?.exercises[0]?.id);
  });

  test('mover y duplicar ejercicios respeta los extremos', () => {
    const form = routineWithTwoExercises();
    const { id, exercises } = firstDay(form);
    expect(exerciseIds(moveExercise(form, id, 0, 1))).toEqual(['dominada', 'press-banca']);
    expect(exerciseIds(moveExercise(form, id, 0, -1))).toEqual(exerciseIds(form));
    expect(exerciseIds(duplicateExercise(form, id, exercises[0]?.id ?? ''))).toEqual([
      'press-banca',
      'press-banca',
      'dominada',
    ]);
    expect(moveDay(form, id, 1).days).toEqual(form.days);
  });

  test('deshacer devuelve lo quitado a su lugar y conserva los cambios posteriores', () => {
    const form = routineWithTwoExercises();
    const { id, exercises } = firstDay(form);
    const removed = removeExercise(form, id, exercises[0]?.id ?? '');
    if (!removed) throw new Error('No se quitó el ejercicio');
    const changed = updateExercise(removed.form, id, exercises[1]?.id ?? '', { note: 'Lento' });
    const restored = restoreRemoval(changed, removed.removal);
    expect(exerciseIds(restored)).toEqual(['press-banca', 'dominada']);
    expect(firstDay(restored).exercises[1]?.note).toBe('Lento');
    const withoutDay = removeDay(form, id);
    expect(withoutDay && restoreRemoval(withoutDay.form, withoutDay.removal)).toEqual(form);
    expect(removeDay(form, 'no-existe')).toBeNull();
  });

  test('resume series y grupos trabajados', () => {
    expect(setsOfDay(firstDay(routineWithTwoExercises()))).toBe(6);
    expect(workedGroups(['press-banca', 'no-existe'])).toEqual(['Pecho']);
  });
});

describe('revisar una rutina', () => {
  test('una rutina completa se guarda y vuelve igual al formulario', () => {
    const form = routineWithTwoExercises();
    const checked = checkRoutine(form);
    if (!checked.ok || checked.draft.kind !== 'routine') throw new Error('Debió ser válida');
    expect(routineFormFrom(checked.draft.name, checked.draft.body)).toEqual(form);
  });

  test('señala cada campo con error y el día donde está', () => {
    const form = routineWithTwoExercises();
    const { id, exercises } = firstDay(form);
    const entryId = exercises[0]?.id ?? '';
    const broken = updateExercise({ ...form, name: ' ' }, id, entryId, { sets: '0', rest: 'x' });
    const checked = checkRoutine(broken);
    if (checked.ok) throw new Error('Debió fallar');
    expect(Object.keys(checked.errors)).toEqual(['name', `${entryId}.sets`, `${entryId}.rest`]);
    expect(dayOfError(broken, `${entryId}.sets`)).toBe(id);
    expect(dayHasError(firstDay(broken), checked.errors)).toBe(true);
  });

  test('marca en su campo los caracteres que no se permiten, con el nombre de la pantalla', () => {
    const form = routineWithTwoExercises();
    const { id, exercises } = firstDay(form);
    const entryId = exercises[0]?.id ?? '';
    const broken = updateExercise({ ...form, name: 'Fuer\u0007za' }, id, entryId, {
      loadHint: '40\u0007kg',
      note: 'Codos\u0007juntos',
    });
    const checked = checkRoutine(broken);
    if (checked.ok) throw new Error('Debió tener errores');
    expect(checked.errors).toEqual({
      name: 'Nombre de la rutina: tiene caracteres que no se permiten.',
      [`${entryId}.loadHint`]: 'Carga: tiene caracteres que no se permiten.',
      [`${entryId}.note`]: 'Indicaciones: tiene caracteres que no se permiten.',
    });
  });

  test('un ejercicio que ya no está en la biblioteca se marca en su fila', () => {
    const form = routineWithTwoExercises();
    const { id, exercises } = firstDay(form);
    const entryId = exercises[0]?.id ?? '';
    const missing = {
      ...form,
      days: form.days.map((day) => ({
        ...day,
        exercises: day.exercises.map((entry) =>
          entry.id === entryId ? { ...entry, exerciseId: 'ya-no-existe' } : entry,
        ),
      })),
    };
    const checked = checkRoutine(missing);
    if (checked.ok) throw new Error('Debió tener errores');
    expect(Object.keys(checked.errors)).toEqual([`${entryId}.exercise`]);
    expect(dayOfError(missing, `${entryId}.exercise`)).toBe(id);
  });

  test('el máximo vacío usa el mínimo y no puede ser menor', () => {
    expect(checkPrescription({ ...FILLED, repsMax: '' })).toMatchObject({ repsMax: 8, errors: {} });
    expect(checkPrescription({ ...FILLED, repsMax: '5' }).errors.repsMax).toContain('menor');
    expect(checkPrescription({ ...FILLED, sets: '2,5' }).errors.sets).toBeDefined();
  });
});

describe('buscar en la biblioteca', () => {
  const idsFor = (text: string) =>
    searchLibrary({ ...EMPTY_LIBRARY_QUERY, text }).map(({ id }) => id);

  test('busca por nombre o músculo sin importar tildes ni mayúsculas', () => {
    expect(idsFor('ELEVACION')).toContain('elevacion-lateral');
    expect(idsFor('pecho')).toContain('press-banca');
    expect(idsFor('press banca')).toEqual(['press-banca']);
    expect(idsFor('zzz')).toEqual([]);
  });

  test('sabe cuándo hay filtros puestos', () => {
    expect(isLibraryFiltered(EMPTY_LIBRARY_QUERY)).toBe(false);
    expect(isLibraryFiltered({ ...EMPTY_LIBRARY_QUERY, level: 'principiante' })).toBe(true);
  });
});
