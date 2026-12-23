import {
  EQUIPMENT,
  EXERCISE_LEVELS,
  type Exercise,
  type ExerciseFilter,
  filterExercises,
} from '../../../../shared/platform/exercises';
import { findMuscle, MUSCLE_GROUPS, MUSCLES } from '../../../../shared/platform/muscles';
import { normalizeSearchText } from '../../contacts/contact-search';

export type LibraryQuery = {
  text: string;
  muscle: string;
  equipment: string;
  level: string;
};

export const EMPTY_LIBRARY_QUERY: LibraryQuery = { text: '', muscle: '', equipment: '', level: '' };

export type FilterOption = { value: string; label: string };
export type FilterGroup = { label: string; options: FilterOption[] };

const toOption = ({ id, name }: { id: string; name: string }): FilterOption => ({
  value: id,
  label: name,
});

export const EQUIPMENT_OPTIONS: FilterOption[] = [
  { value: '', label: 'Todo el equipo' },
  ...EQUIPMENT.map(toOption),
];

export const LEVEL_OPTIONS: FilterOption[] = [
  { value: '', label: 'Todos los niveles' },
  ...EXERCISE_LEVELS.map(toOption),
];

export const MUSCLE_OPTION_GROUPS: FilterGroup[] = MUSCLE_GROUPS.map((group) => ({
  label: group.name,
  options: MUSCLES.filter((muscle) => muscle.group === group.id).map(toOption),
}));

const searchableText = (exercise: Exercise): string =>
  normalizeSearchText(
    [
      exercise.name,
      ...exercise.primary.flatMap((id) => {
        const muscle = findMuscle(id);
        const group = MUSCLE_GROUPS.find((known) => known.id === muscle?.group);
        return [muscle?.name ?? '', group?.name ?? ''];
      }),
    ].join(' '),
  );

export function searchLibrary({ text, ...filter }: LibraryQuery): Exercise[] {
  const words = normalizeSearchText(text).split(/\s+/).filter(Boolean);
  const byFilter: ExerciseFilter = filter;
  return filterExercises(byFilter).filter((exercise) => {
    const content = searchableText(exercise);
    return words.every((word) => content.includes(word));
  });
}

export const isLibraryFiltered = (query: LibraryQuery): boolean =>
  Object.values(query).some((value) => value.trim() !== '');

export const equipmentLabel = (exercise: Exercise): string =>
  exercise.equipment.map((id) => EQUIPMENT.find((known) => known.id === id)?.name ?? id).join(', ');

export const levelLabel = (exercise: Exercise): string =>
  EXERCISE_LEVELS.find(({ id }) => id === exercise.level)?.name ?? exercise.level;
