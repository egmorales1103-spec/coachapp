import type { Result } from '../result';
import type { IsoDate } from '../rules/date';
import { findExercise } from './exercises';
import {
  assertUnique,
  field,
  InputError,
  readBoolean,
  readDate,
  readInstant,
  readInteger,
  readList,
  readRecord,
  readText,
  readUuid,
  toResult,
} from './input';
import { PROGRAM_LIMITS } from './programs';

export const EVENT_LIMITS = {
  batch: 50,
  setsPerWorkout: 300,
  loadGrams: 1_000_000,
  reps: 1000,
} as const;

export interface LoggedSet {
  entryId: string;
  exerciseId: string;
  setNumber: number;
  reps: number;
  loadGrams: number | null;
  doneAt: string;
}

export interface WorkoutEvent {
  type: 'workout';
  id: string;
  routineId: string;
  routineName: string;
  dayId: string;
  dayName: string;
  performedOn: IsoDate;
  startedAt: string;
  finishedAt: string;
  plannedSets: number;
  sets: LoggedSet[];
}

export interface MealCheckEvent {
  type: 'meal-check';
  id: string;
  dietId: string;
  mealId: string;
  mealName: string;
  checkedOn: IsoDate;
  isDone: boolean;
  changedAt: string;
}

export interface PlanRequestEvent {
  type: 'plan-request';
  id: string;
  planId: number;
  planName: string;
  requestedAt: string;
}

export interface DeletionRequestEvent {
  type: 'deletion-request';
  id: string;
  requestedAt: string;
}

export type ClientEvent = WorkoutEvent | MealCheckEvent | PlanRequestEvent | DeletionRequestEvent;

export interface SequencedEvent {
  sequence: number;
  clientId: string;
  event: ClientEvent;
}

const readName = (input: unknown, label: string): string =>
  readText(input, { label, max: PROGRAM_LIMITS.name, required: true });

function readSet(input: unknown): LoggedSet {
  const set = readRecord(input, 'Serie');
  const exerciseId = field(set, 'exerciseId');
  if (typeof exerciseId !== 'string' || !findExercise(exerciseId)) {
    throw new InputError('exercise-unknown', 'Serie: el ejercicio no está en la biblioteca.');
  }
  const load = field(set, 'loadGrams');
  return {
    entryId: readUuid(field(set, 'entryId'), 'Serie'),
    exerciseId,
    setNumber: readInteger(field(set, 'setNumber'), {
      label: 'Número de serie',
      min: 1,
      max: PROGRAM_LIMITS.sets,
    }),
    reps: readInteger(field(set, 'reps'), {
      label: 'Repeticiones hechas',
      min: 0,
      max: EVENT_LIMITS.reps,
    }),
    loadGrams:
      load === null
        ? null
        : readInteger(load, { label: 'Carga', min: 0, max: EVENT_LIMITS.loadGrams }),
    doneAt: readInstant(field(set, 'doneAt'), 'Serie'),
  };
}

function readWorkout(event: object, id: string): WorkoutEvent {
  const sets = readList(field(event, 'sets'), 'Series', EVENT_LIMITS.setsPerWorkout).map(readSet);
  assertUnique(
    sets.map((set) => `${set.entryId}/${set.setNumber}`),
    'Series',
  );
  const startedAt = readInstant(field(event, 'startedAt'), 'Inicio');
  const finishedAt = readInstant(field(event, 'finishedAt'), 'Final');
  if (finishedAt < startedAt) {
    throw new InputError('workout-order', 'El entrenamiento no puede terminar antes de empezar.');
  }
  return {
    type: 'workout',
    id,
    routineId: readUuid(field(event, 'routineId'), 'Rutina'),
    routineName: readName(field(event, 'routineName'), 'Rutina'),
    dayId: readUuid(field(event, 'dayId'), 'Día'),
    dayName: readName(field(event, 'dayName'), 'Día'),
    performedOn: readDate(field(event, 'performedOn'), 'Entrenamiento'),
    startedAt,
    finishedAt,
    plannedSets: readInteger(field(event, 'plannedSets'), {
      label: 'Series planeadas',
      min: 0,
      max: EVENT_LIMITS.setsPerWorkout,
    }),
    sets,
  };
}

export function readClientEvent(input: unknown): ClientEvent {
  const event = readRecord(input, 'Registro');
  const id = readUuid(field(event, 'id'), 'Registro');
  switch (field(event, 'type')) {
    case 'workout':
      return readWorkout(event, id);
    case 'meal-check':
      return {
        type: 'meal-check',
        id,
        dietId: readUuid(field(event, 'dietId'), 'Dieta'),
        mealId: readUuid(field(event, 'mealId'), 'Comida'),
        mealName: readName(field(event, 'mealName'), 'Comida'),
        checkedOn: readDate(field(event, 'checkedOn'), 'Comida'),
        isDone: readBoolean(field(event, 'isDone'), 'Comida'),
        changedAt: readInstant(field(event, 'changedAt'), 'Comida'),
      };
    case 'plan-request':
      return {
        type: 'plan-request',
        id,
        planId: readInteger(field(event, 'planId'), {
          label: 'Plan',
          min: 1,
          max: Number.MAX_SAFE_INTEGER,
        }),
        planName: readName(field(event, 'planName'), 'Plan'),
        requestedAt: readInstant(field(event, 'requestedAt'), 'Solicitud'),
      };
    case 'deletion-request':
      return {
        type: 'deletion-request',
        id,
        requestedAt: readInstant(field(event, 'requestedAt'), 'Solicitud'),
      };
    default:
      throw new InputError('event-unknown', 'El tipo de registro no es válido.');
  }
}

export const parseClientEvent = (input: unknown): Result<ClientEvent> =>
  toResult(() => readClientEvent(input));

export const parseEventBatch = (input: unknown): Result<ClientEvent[]> =>
  toResult(() =>
    readList(field(readRecord(input, 'Registros'), 'events'), 'Registros', EVENT_LIMITS.batch).map(
      readClientEvent,
    ),
  );
