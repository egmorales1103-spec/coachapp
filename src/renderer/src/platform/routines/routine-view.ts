import { EXERCISES, findExercise } from '../../../../shared/platform/exercises';
import { findMuscle, MUSCLE_GROUPS } from '../../../../shared/platform/muscles';
import {
  PROGRAM_LIMITS,
  type ProgramDraft,
  parseProgramDraft,
  type RoutineBody,
} from '../../../../shared/platform/programs';

export type ExerciseForm = {
  id: string;
  exerciseId: string;
  sets: string;
  repsMin: string;
  repsMax: string;
  rest: string;
  loadHint: string;
  note: string;
};

export type DayForm = {
  id: string;
  name: string;
  weekdays: number[];
  exercises: ExerciseForm[];
};

export type RoutineForm = { name: string; days: DayForm[] };

export type Removal =
  | { kind: 'day'; day: DayForm; index: number }
  | { kind: 'exercise'; dayId: string; exercise: ExerciseForm; index: number };

export type FieldErrors = Readonly<Record<string, string>>;

export type RoutineCheck = { ok: true; draft: ProgramDraft } | { ok: false; errors: FieldErrors };

export type Prescription = Pick<ExerciseForm, 'sets' | 'repsMin' | 'repsMax' | 'rest'>;

export const FORM_ERROR_KEY = 'form';
export const NAME_ERROR_KEY = 'name';
export const COPY_SUFFIX = ' (copia)';

const EMPTY_PRESCRIPTION: Prescription = { sets: '', repsMin: '', repsMax: '', rest: '' };
const WHOLE_NUMBER = /^\d{1,6}$/;

export const newId = (): string => crypto.randomUUID();

export const fieldKey = (id: string, field: string): string => `${id}.${field}`;

export const exerciseName = (exerciseId: string): string =>
  findExercise(exerciseId)?.name ?? 'Ejercicio que ya no está en la biblioteca';

export const emptyDay = (position: number): DayForm => ({
  id: newId(),
  name: `Día ${position}`,
  weekdays: [],
  exercises: [],
});

export const emptyRoutineForm = (): RoutineForm => ({ name: '', days: [emptyDay(1)] });

export const routineFormFrom = (name: string, body: RoutineBody): RoutineForm => ({
  name,
  days: body.days.map((day) => ({
    ...day,
    weekdays: [...day.weekdays],
    exercises: day.exercises.map(({ sets, repsMin, repsMax, restSeconds, ...exercise }) => ({
      ...exercise,
      sets: String(sets),
      repsMin: String(repsMin),
      repsMax: String(repsMax),
      rest: String(restSeconds),
    })),
  })),
});

const copiedName = (name: string): string =>
  `${[...name].slice(0, PROGRAM_LIMITS.name - COPY_SUFFIX.length).join('')}${COPY_SUFFIX}`;

export const copyName = copiedName;

export function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const item = items[from];
  if (item === undefined || to < 0 || to >= items.length || from === to) return [...items];
  return insertAt(
    items.filter((_, index) => index !== from),
    to,
    item,
  );
}

const changeDay = (
  form: RoutineForm,
  dayId: string,
  change: (day: DayForm) => DayForm,
): RoutineForm => ({
  ...form,
  days: form.days.map((day) => (day.id === dayId ? change(day) : day)),
});

export const updateDay = (
  form: RoutineForm,
  dayId: string,
  changes: Partial<Pick<DayForm, 'name' | 'weekdays'>>,
): RoutineForm => changeDay(form, dayId, (day) => ({ ...day, ...changes }));

export const canAddDay = (form: RoutineForm): boolean => form.days.length < PROGRAM_LIMITS.days;

export const canAddExercise = (day: DayForm): boolean =>
  day.exercises.length < PROGRAM_LIMITS.exercisesPerDay;

export const addDay = (form: RoutineForm): RoutineForm =>
  canAddDay(form) ? { ...form, days: [...form.days, emptyDay(form.days.length + 1)] } : form;

export function duplicateDay(form: RoutineForm, dayId: string): RoutineForm {
  const index = form.days.findIndex((day) => day.id === dayId);
  const source = form.days[index];
  if (!source || !canAddDay(form)) return form;
  const copy: DayForm = {
    id: newId(),
    name: copiedName(source.name),
    weekdays: [],
    exercises: source.exercises.map((exercise) => ({ ...exercise, id: newId() })),
  };
  return { ...form, days: insertAt(form.days, index + 1, copy) };
}

export function moveDay(form: RoutineForm, dayId: string, offset: number): RoutineForm {
  const from = form.days.findIndex((day) => day.id === dayId);
  return { ...form, days: moveItem(form.days, from, from + offset) };
}

export const lastPrescription = (day: DayForm): Prescription => {
  const last = day.exercises.at(-1);
  if (!last) return EMPTY_PRESCRIPTION;
  return { sets: last.sets, repsMin: last.repsMin, repsMax: last.repsMax, rest: last.rest };
};

export const addExercise = (
  form: RoutineForm,
  dayId: string,
  exerciseId: string,
  prescription?: Prescription,
): RoutineForm =>
  changeDay(form, dayId, (day) =>
    canAddExercise(day)
      ? {
          ...day,
          exercises: [
            ...day.exercises,
            {
              id: newId(),
              exerciseId,
              loadHint: '',
              note: '',
              ...(prescription ?? lastPrescription(day)),
            },
          ],
        }
      : day,
  );

export const updateExercise = (
  form: RoutineForm,
  dayId: string,
  entryId: string,
  changes: Partial<Omit<ExerciseForm, 'id' | 'exerciseId'>>,
): RoutineForm =>
  changeDay(form, dayId, (day) => ({
    ...day,
    exercises: day.exercises.map((exercise) =>
      exercise.id === entryId ? { ...exercise, ...changes } : exercise,
    ),
  }));

export const duplicateExercise = (form: RoutineForm, dayId: string, entryId: string): RoutineForm =>
  changeDay(form, dayId, (day) => {
    const index = day.exercises.findIndex((exercise) => exercise.id === entryId);
    const source = day.exercises[index];
    if (!source || !canAddExercise(day)) return day;
    return {
      ...day,
      exercises: insertAt(day.exercises, index + 1, { ...source, id: newId() }),
    };
  });

export const moveExercise = (
  form: RoutineForm,
  dayId: string,
  from: number,
  to: number,
): RoutineForm =>
  changeDay(form, dayId, (day) => ({ ...day, exercises: moveItem(day.exercises, from, to) }));

export function removeDay(
  form: RoutineForm,
  dayId: string,
): { form: RoutineForm; removal: Removal } | null {
  const index = form.days.findIndex((day) => day.id === dayId);
  const day = form.days[index];
  if (!day) return null;
  return {
    form: { ...form, days: form.days.filter(({ id }) => id !== dayId) },
    removal: { kind: 'day', day, index },
  };
}

export function removeExercise(
  form: RoutineForm,
  dayId: string,
  entryId: string,
): { form: RoutineForm; removal: Removal } | null {
  const day = form.days.find(({ id }) => id === dayId);
  const index = day?.exercises.findIndex(({ id }) => id === entryId) ?? -1;
  const exercise = day?.exercises[index];
  if (!exercise) return null;
  return {
    form: changeDay(form, dayId, (current) => ({
      ...current,
      exercises: current.exercises.filter(({ id }) => id !== entryId),
    })),
    removal: { kind: 'exercise', dayId, exercise, index },
  };
}

export function restoreRemoval(form: RoutineForm, removal: Removal): RoutineForm {
  if (removal.kind === 'day') {
    return { ...form, days: insertAt(form.days, removal.index, removal.day) };
  }
  return changeDay(form, removal.dayId, (day) => ({
    ...day,
    exercises: insertAt(day.exercises, removal.index, removal.exercise),
  }));
}

export const removalLabel = (removal: Removal): string =>
  removal.kind === 'day'
    ? `Quitaste «${removal.day.name || 'Día sin nombre'}».`
    : `Quitaste ${exerciseName(removal.exercise.exerciseId)}.`;

export function readWholeNumber(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= min && value <= max ? value : null;
}

type PrescriptionCheck = {
  sets: number | null;
  repsMin: number | null;
  repsMax: number | null;
  rest: number | null;
  errors: Partial<Record<keyof Prescription, string>>;
};

export function checkPrescription(values: Prescription): PrescriptionCheck {
  const { sets: maxSets, reps: maxReps, restSeconds: maxRest } = PROGRAM_LIMITS;
  const sets = readWholeNumber(values.sets, 1, maxSets);
  const repsMin = readWholeNumber(values.repsMin, 1, maxReps);
  const repsMax =
    values.repsMax.trim() === '' ? repsMin : readWholeNumber(values.repsMax, 1, maxReps);
  const rest = readWholeNumber(values.rest, 0, maxRest);
  const errors: PrescriptionCheck['errors'] = {};
  if (sets === null) errors.sets = `Series: usá un número entre 1 y ${maxSets}.`;
  if (repsMin === null) errors.repsMin = `Repeticiones: usá un número entre 1 y ${maxReps}.`;
  else if (repsMax === null) errors.repsMax = `Repeticiones: usá un número entre 1 y ${maxReps}.`;
  else if (repsMax < repsMin) {
    errors.repsMax = 'Repeticiones: el máximo no puede ser menor que el mínimo.';
  }
  if (rest === null) {
    errors.rest = `Descanso: usá segundos entre 0 y ${maxRest}. Si no lleva, escribí 0.`;
  }
  return { sets, repsMin, repsMax, rest, errors };
}

export function checkRoutine(form: RoutineForm): RoutineCheck {
  const errors: Record<string, string> = {};
  if (form.name.trim() === '') errors[NAME_ERROR_KEY] = 'Escribí un nombre para la rutina.';
  const days = form.days.map((day) => {
    if (day.name.trim() === '') errors[fieldKey(day.id, 'name')] = 'Escribí un nombre para el día.';
    return {
      id: day.id,
      name: day.name,
      weekdays: day.weekdays,
      exercises: day.exercises.map((exercise) => {
        const checked = checkPrescription(exercise);
        for (const [name, message] of Object.entries(checked.errors)) {
          errors[fieldKey(exercise.id, name)] = message;
        }
        return {
          id: exercise.id,
          exerciseId: exercise.exerciseId,
          sets: checked.sets,
          repsMin: checked.repsMin,
          repsMax: checked.repsMax,
          restSeconds: checked.rest,
          loadHint: exercise.loadHint,
          note: exercise.note,
        };
      }),
    };
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const parsed = parseProgramDraft({ kind: 'routine', name: form.name, body: { days } });
  return parsed.ok
    ? { ok: true, draft: parsed.value }
    : {
        ok: false,
        errors: { [FORM_ERROR_KEY]: parsed.errors[0]?.message ?? 'Revisá los datos de la rutina.' },
      };
}

export const dayOfError = (form: RoutineForm, key: string): string | null => {
  const [id] = key.split('.');
  return (
    form.days.find((day) => day.id === id || day.exercises.some((exercise) => exercise.id === id))
      ?.id ?? null
  );
};

export const dayHasError = (day: DayForm, errors: FieldErrors): boolean =>
  Object.keys(errors).some((key) => {
    const [id] = key.split('.');
    return day.id === id || day.exercises.some((exercise) => exercise.id === id);
  });

export const countLabel = (count: number, one: string, many: string): string =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

export const exerciseCountLabel = (count: number): string =>
  count === 0 ? 'Sin ejercicios' : countLabel(count, 'ejercicio', 'ejercicios');

export const setsOfDay = (day: DayForm): number =>
  day.exercises.reduce(
    (total, { sets }) => total + (readWholeNumber(sets, 1, PROGRAM_LIMITS.sets) ?? 0),
    0,
  );

export function workedGroups(exerciseIds: readonly string[]): string[] {
  const groups = new Set(
    exerciseIds.flatMap((id) =>
      (findExercise(id)?.primary ?? []).map((muscle) => findMuscle(muscle)?.group),
    ),
  );
  return MUSCLE_GROUPS.filter(({ id }) => groups.has(id)).map(({ name }) => name);
}

export const muscleNames = (ids: readonly string[]): string =>
  ids.map((id) => findMuscle(id)?.name ?? id).join(', ');

export const LIBRARY_SIZE = EXERCISES.length;
