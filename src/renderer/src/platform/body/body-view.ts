import { EXERCISES, type Exercise } from '../../../../shared/platform/exercises';
import {
  findMuscle,
  MUSCLE_GROUPS,
  MUSCLES,
  type Muscle,
  type MuscleId,
} from '../../../../shared/platform/muscles';
import type { ProgramDraft, RoutineBody } from '../../../../shared/platform/programs';
import { searchLibrary } from '../routines/exercise-library-view';
import {
  addExercise,
  canAddExercise,
  checkPrescription,
  checkRoutine,
  EMPTY_PRESCRIPTION,
  lastPrescription,
  type Prescription,
  routineFormFrom,
} from '../routines/routine-view';

export const BODY_TITLE = 'Cuerpo';
export const ALL_EXERCISES_TITLE = 'Todos los ejercicios';
export const NO_ANIMATION_MESSAGE = 'Todavía no tiene animación. Seguí los pasos.';
export const VIEWER_FAILED_TITLE = 'El cuerpo en 3D no se pudo cargar.';
export const VIEWER_FAILED_DETAIL = 'La lista de músculos y ejercicios funciona igual.';

export type MuscleEntry = Muscle & { exerciseCount: number };
export type MuscleGroupEntry = { id: string; name: string; muscles: MuscleEntry[] };

const worksMuscle = (exercise: Exercise, id: MuscleId): boolean =>
  exercise.primary.includes(id) || exercise.secondary.includes(id);

export const musclesByGroup = (): MuscleGroupEntry[] =>
  MUSCLE_GROUPS.map(({ id, name }) => ({
    id,
    name,
    muscles: MUSCLES.filter(({ group }) => group === id).map((muscle) => ({
      ...muscle,
      exerciseCount: EXERCISES.filter((exercise) => worksMuscle(exercise, muscle.id)).length,
    })),
  }));

export type MuscleRole = 'primary' | 'secondary';
export type MuscleExercise = { exercise: Exercise; role: MuscleRole | null };

function roleOf(exercise: Exercise, muscle: MuscleId | null): MuscleRole | null {
  if (muscle === null) return null;
  return exercise.primary.includes(muscle) ? 'primary' : 'secondary';
}

export const exercisesForMuscle = (
  muscle: MuscleId | null,
  equipment: string,
  level: string,
): MuscleExercise[] =>
  searchLibrary({ text: '', muscle: muscle ?? '', equipment, level }).map((exercise) => ({
    exercise,
    role: roleOf(exercise, muscle),
  }));

export const muscleTitle = (muscle: MuscleId | null): string =>
  muscle === null ? ALL_EXERCISES_TITLE : (findMuscle(muscle)?.name ?? muscle);

export type RoutineProgram = { name: string; body: RoutineBody };

export function prescriptionFor(routine: RoutineProgram, dayId: string): Prescription {
  const day = routineFormFrom(routine.name, routine.body).days.find(({ id }) => id === dayId);
  return day ? lastPrescription(day) : EMPTY_PRESCRIPTION;
}

export type PrescriptionErrors = Partial<Record<keyof Prescription, string>>;

export type RoutineAddition =
  | { ok: true; draft: ProgramDraft }
  | { ok: false; errors: PrescriptionErrors; message: string | null };

export function routineWithExercise(
  routine: RoutineProgram,
  dayId: string,
  exerciseId: string,
  prescription: Prescription,
): RoutineAddition {
  const { errors } = checkPrescription(prescription);
  if (Object.keys(errors).length > 0) return { ok: false, errors, message: null };
  const form = routineFormFrom(routine.name, routine.body);
  const day = form.days.find(({ id }) => id === dayId);
  if (!day || !canAddExercise(day)) {
    return { ok: false, errors: {}, message: 'Ese día ya no acepta más ejercicios. Elegí otro.' };
  }
  const checked = checkRoutine(addExercise(form, dayId, exerciseId, prescription));
  return checked.ok
    ? checked
    : { ok: false, errors: {}, message: Object.values(checked.errors)[0] ?? null };
}
