import type { Result } from '../result';
import { findExercise } from './exercises';
import {
  assertUnique,
  field,
  InputError,
  readInteger,
  readList,
  readRecord,
  readText,
  readUuid,
  toResult,
} from './input';

export const PROGRAM_KINDS = ['routine', 'diet'] as const;
export type ProgramKind = (typeof PROGRAM_KINDS)[number];

export const PROGRAM_LIMITS = {
  name: 80,
  days: 14,
  exercisesPerDay: 30,
  sets: 20,
  reps: 100,
  restSeconds: 900,
  loadHint: 60,
  note: 400,
  meals: 12,
  mealDescription: 1500,
  guidance: 2000,
  assignedRoutines: 5,
} as const;

export interface RoutineExercise {
  id: string;
  exerciseId: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  loadHint: string;
  note: string;
}

export interface RoutineDay {
  id: string;
  name: string;
  weekdays: number[];
  exercises: RoutineExercise[];
}

export interface RoutineBody {
  days: RoutineDay[];
}

export interface DietMeal {
  id: string;
  name: string;
  time: string | null;
  weekdays: number[];
  description: string;
}

export interface DietBody {
  guidance: string;
  meals: DietMeal[];
}

export type ProgramContent =
  | { kind: 'routine'; body: RoutineBody }
  | { kind: 'diet'; body: DietBody };

export type ProgramDraft = ProgramContent & { name: string };

const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;

function readWeekdays(input: unknown, label: string): number[] {
  const days = readList(input, label, 7).map((day) => readInteger(day, { label, min: 1, max: 7 }));
  assertUnique(days.map(String), label);
  return days.sort((first, second) => first - second);
}

function readRoutineExercise(input: unknown): RoutineExercise {
  const entry = readRecord(input, 'Ejercicio');
  const exerciseId = field(entry, 'exerciseId');
  if (typeof exerciseId !== 'string' || !findExercise(exerciseId)) {
    throw new InputError('exercise-unknown', 'Ejercicio: no está en la biblioteca.');
  }
  const repsRule = { label: 'Repeticiones', min: 1, max: PROGRAM_LIMITS.reps };
  const repsMin = readInteger(field(entry, 'repsMin'), repsRule);
  const repsMax = readInteger(field(entry, 'repsMax'), repsRule);
  if (repsMax < repsMin) {
    throw new InputError('reps-order', 'Repeticiones: el máximo no puede ser menor que el mínimo.');
  }
  return {
    id: readUuid(field(entry, 'id'), 'Ejercicio'),
    exerciseId,
    sets: readInteger(field(entry, 'sets'), { label: 'Series', min: 1, max: PROGRAM_LIMITS.sets }),
    repsMin,
    repsMax,
    restSeconds: readInteger(field(entry, 'restSeconds'), {
      label: 'Descanso en segundos',
      min: 0,
      max: PROGRAM_LIMITS.restSeconds,
    }),
    loadHint: readText(field(entry, 'loadHint'), { label: 'Carga', max: PROGRAM_LIMITS.loadHint }),
    note: readText(field(entry, 'note'), {
      label: 'Indicaciones',
      max: PROGRAM_LIMITS.note,
      multiline: true,
    }),
  };
}

function readRoutineDay(input: unknown): RoutineDay {
  const day = readRecord(input, 'Día');
  const exercises = readList(
    field(day, 'exercises'),
    'Ejercicios del día',
    PROGRAM_LIMITS.exercisesPerDay,
  ).map(readRoutineExercise);
  return {
    id: readUuid(field(day, 'id'), 'Día'),
    name: readText(field(day, 'name'), {
      label: 'Nombre del día',
      max: PROGRAM_LIMITS.name,
      required: true,
    }),
    weekdays: readWeekdays(field(day, 'weekdays'), 'Días de la semana'),
    exercises,
  };
}

function readRoutineBody(input: unknown): RoutineBody {
  const days = readList(
    field(readRecord(input, 'Rutina'), 'days'),
    'Días de la rutina',
    PROGRAM_LIMITS.days,
  ).map(readRoutineDay);
  assertUnique(
    days.flatMap((day) => [day.id, ...day.exercises.map((exercise) => exercise.id)]),
    'Rutina',
  );
  return { days };
}

function readMeal(input: unknown): DietMeal {
  const meal = readRecord(input, 'Comida');
  const time = field(meal, 'time') ?? null;
  if (time !== null && (typeof time !== 'string' || !TIME_FORMAT.test(time))) {
    throw new InputError('time-invalid', 'Hora de la comida: usá el formato HH:MM.');
  }
  return {
    id: readUuid(field(meal, 'id'), 'Comida'),
    name: readText(field(meal, 'name'), {
      label: 'Nombre de la comida',
      max: PROGRAM_LIMITS.name,
      required: true,
    }),
    time,
    weekdays: readWeekdays(field(meal, 'weekdays'), 'Días de la comida'),
    description: readText(field(meal, 'description'), {
      label: 'Qué comer',
      max: PROGRAM_LIMITS.mealDescription,
      multiline: true,
      required: true,
    }),
  };
}

function readDietBody(input: unknown): DietBody {
  const diet = readRecord(input, 'Dieta');
  const meals = readList(field(diet, 'meals'), 'Comidas', PROGRAM_LIMITS.meals).map(readMeal);
  assertUnique(
    meals.map((meal) => meal.id),
    'Comidas',
  );
  return {
    guidance: readText(field(diet, 'guidance'), {
      label: 'Indicaciones generales',
      max: PROGRAM_LIMITS.guidance,
      multiline: true,
    }),
    meals,
  };
}

export function readProgramKind(input: unknown): ProgramKind {
  const kind = PROGRAM_KINDS.find((known) => known === input);
  if (!kind) throw new InputError('program-kind-invalid', 'El tipo de programa no es válido.');
  return kind;
}

export function readProgramDraft(input: unknown): ProgramDraft {
  const draft = readRecord(input, 'Programa');
  const kind = readProgramKind(field(draft, 'kind'));
  const name = readText(field(draft, 'name'), {
    label: 'Nombre',
    max: PROGRAM_LIMITS.name,
    required: true,
  });
  return kind === 'routine'
    ? { kind, name, body: readRoutineBody(field(draft, 'body')) }
    : { kind, name, body: readDietBody(field(draft, 'body')) };
}

export const parseProgramDraft = (input: unknown): Result<ProgramDraft> =>
  toResult(() => readProgramDraft(input));

export function weekdayOf(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export const appliesOn = (weekdays: readonly number[], date: string): boolean =>
  weekdays.length === 0 || weekdays.includes(weekdayOf(date));

export const routineDaysOn = (body: RoutineBody, date: string): RoutineDay[] =>
  body.days.filter((day) => day.weekdays.includes(weekdayOf(date)));

export function publishableProblem(content: ProgramContent): string | null {
  if (content.kind === 'diet') {
    return content.body.meals.length === 0 ? 'Agregá al menos una comida.' : null;
  }
  if (content.body.days.length === 0) return 'Agregá al menos un día.';
  return content.body.days.some((day) => day.exercises.length === 0)
    ? 'Cada día necesita al menos un ejercicio.'
    : null;
}
