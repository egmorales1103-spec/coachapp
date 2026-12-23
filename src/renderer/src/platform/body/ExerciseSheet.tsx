import type { Exercise } from '../../../../shared/platform/exercises';
import { findMuscle, type MuscleId } from '../../../../shared/platform/muscles';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { equipmentLabel, levelLabel } from '../routines/exercise-library-view';
import styles from './ExerciseSheet.module.css';
import { ExerciseTechnique } from './ExerciseTechnique';

type ExerciseSheetProps = {
  exercise: Exercise;
  backLabel: string;
  note: string | null;
  onBack: () => void;
  onSelectMuscle: (muscle: MuscleId) => void;
  onAddToRoutine: () => void;
};

export function ExerciseSheet({
  exercise,
  backLabel,
  note,
  onBack,
  onSelectMuscle,
  onAddToRoutine,
}: ExerciseSheetProps) {
  const muscleList = (label: string, muscles: readonly MuscleId[]) => (
    <div className={styles.muscleGroup}>
      <h3>{label}</h3>
      <ul>
        {muscles.map((id) => (
          <li key={id}>
            <button type="button" onClick={() => onSelectMuscle(id)}>
              {findMuscle(id)?.name ?? id}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <article className={styles.sheet} aria-labelledby="exercise-sheet-title">
      <button type="button" className={styles.back} onClick={onBack}>
        <Icon name="arrow-left" />
        {backLabel}
      </button>
      <header className={styles.header}>
        <h2 id="exercise-sheet-title" tabIndex={-1}>
          {exercise.name}
        </h2>
        <p>
          {equipmentLabel(exercise)} · {levelLabel(exercise)}
        </p>
        {note && <p className={styles.note}>{note}</p>}
      </header>
      <Button variant="primary" icon="plus" onClick={onAddToRoutine}>
        Agregar a una rutina
      </Button>
      <ExerciseTechnique exercise={exercise} />
      <div className={styles.muscles}>
        {muscleList('Músculos principales', exercise.primary)}
        {exercise.secondary.length > 0 && muscleList('También trabajan', exercise.secondary)}
      </div>
    </article>
  );
}
