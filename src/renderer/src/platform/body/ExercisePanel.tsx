import type { Exercise } from '../../../../shared/platform/exercises';
import { findMuscle, type MuscleId } from '../../../../shared/platform/muscles';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import {
  EQUIPMENT_OPTIONS,
  equipmentLabel,
  LEVEL_OPTIONS,
  levelLabel,
} from '../routines/exercise-library-view';
import { exerciseCountLabel } from '../routines/routine-view';
import { FilterSelect } from '../shared/FilterSelect';
import { exercisesForMuscle, type MuscleRole, muscleTitle } from './body-view';
import styles from './ExercisePanel.module.css';

export type ExerciseFilters = { equipment: string; level: string };

export const NO_FILTERS: ExerciseFilters = { equipment: '', level: '' };

type ExercisePanelProps = {
  muscle: MuscleId | null;
  filters: ExerciseFilters;
  isAnimated: (exerciseId: string) => boolean;
  onFilter: (filters: ExerciseFilters) => void;
  onOpen: (exercise: Exercise) => void;
};

const detailOf = (exercise: Exercise, role: MuscleRole | null): string =>
  role === 'secondary'
    ? `${equipmentLabel(exercise)} · Trabaja como apoyo`
    : `${equipmentLabel(exercise)} · ${levelLabel(exercise)}`;

export function ExercisePanel({
  muscle,
  filters,
  isAnimated,
  onFilter,
  onOpen,
}: ExercisePanelProps) {
  const { equipment, level } = filters;
  const entries = exercisesForMuscle(muscle, equipment, level);
  return (
    <>
      <header className={styles.header}>
        <h2 id="body-panel-title" tabIndex={-1}>
          {muscleTitle(muscle)}
        </h2>
        <p role="status">
          {muscle ? findMuscle(muscle)?.action : exerciseCountLabel(entries.length)}
        </p>
      </header>
      <div className={styles.filters}>
        <FilterSelect
          label="Equipo"
          value={equipment}
          options={EQUIPMENT_OPTIONS}
          onChange={(next) => onFilter({ ...filters, equipment: next })}
        />
        <FilterSelect
          label="Nivel"
          value={level}
          options={LEVEL_OPTIONS}
          onChange={(next) => onFilter({ ...filters, level: next })}
        />
      </div>
      {entries.length === 0 ? (
        <div className={styles.empty}>
          <p>No hay ejercicios con estos filtros.</p>
          <Button onClick={() => onFilter(NO_FILTERS)}>Limpiar filtros</Button>
        </div>
      ) : (
        <ul className={styles.list}>
          {entries.map(({ exercise, role }) => (
            <li key={exercise.id}>
              <button type="button" className={styles.exercise} onClick={() => onOpen(exercise)}>
                <span className={styles.text}>
                  <span className={styles.name}>{exercise.name}</span>
                  <span className={styles.detail}>{detailOf(exercise, role)}</span>
                </span>
                {isAnimated(exercise.id) && (
                  <span className={styles.animated}>
                    <Icon name="play" size={12} label="Con animación" />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
