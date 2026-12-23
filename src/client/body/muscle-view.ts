import {
  EQUIPMENT,
  type EquipmentId,
  EXERCISE_LEVELS,
  type Exercise,
  type ExerciseLevel,
  filterExercises,
} from '../../shared/platform/exercises';
import {
  MUSCLE_GROUPS,
  MUSCLES,
  type Muscle,
  type MuscleGroupId,
  type MuscleId,
} from '../../shared/platform/muscles';

export interface BodyFilter {
  equipment: EquipmentId | 'all';
  level: ExerciseLevel | 'all';
}

export const NO_FILTER: BodyFilter = { equipment: 'all', level: 'all' };

export const EQUIPMENT_OPTIONS: readonly { value: BodyFilter['equipment']; label: string }[] = [
  { value: 'all', label: 'Todo' },
  ...EQUIPMENT.map(({ id, name }) => ({ value: id, label: name })),
];

export const LEVEL_OPTIONS: readonly { value: BodyFilter['level']; label: string }[] = [
  { value: 'all', label: 'Todos' },
  ...EXERCISE_LEVELS.map(({ id, name }) => ({ value: id, label: name })),
];

export interface MuscleSummary {
  muscle: Muscle;
  exerciseCount: number;
}

export interface MuscleGroupView {
  id: MuscleGroupId;
  name: string;
  muscles: MuscleSummary[];
}

export const exercisesFor = (muscle: MuscleId, { equipment, level }: BodyFilter): Exercise[] =>
  filterExercises({
    muscle,
    equipment: equipment === 'all' ? null : equipment,
    level: level === 'all' ? null : level,
  });

export const muscleGroups = (filter: BodyFilter): MuscleGroupView[] =>
  MUSCLE_GROUPS.map(({ id, name }) => ({
    id,
    name,
    muscles: MUSCLES.filter(({ group }) => group === id).map((muscle) => ({
      muscle,
      exerciseCount: exercisesFor(muscle.id, filter).length,
    })),
  }));

export function splitByRole(
  exercises: readonly Exercise[],
  muscle: MuscleId,
): { main: Exercise[]; support: Exercise[] } {
  const isMain = ({ primary }: Exercise) => primary.includes(muscle);
  return {
    main: exercises.filter(isMain),
    support: exercises.filter((exercise) => !isMain(exercise)),
  };
}
