import type { Exercise } from '../../../../shared/platform/exercises';
import { findMuscle, type MuscleId } from '../../../../shared/platform/muscles';
import { Button } from '../../components/Button';
import { equipmentLabel, levelLabel } from '../routines/exercise-library-view';
import styles from './ExerciseSheet.module.css';

type ExerciseSheetProps = {
  exercise: Exercise;
  selectedMuscle: MuscleId | null;
  onSelectMuscle: (muscle: MuscleId) => void;
  onAddToRoutine: () => void;
};

export function ExerciseSheet({
  exercise,
  selectedMuscle,
  onSelectMuscle,
  onAddToRoutine,
}: ExerciseSheetProps) {
  const muscleList = (label: string, muscles: readonly MuscleId[]) => (
    <div className={styles.muscleGroup}>
      <h3>{label}</h3>
      <ul>
        {muscles.map((id) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={id === selectedMuscle}
              onClick={() => onSelectMuscle(id)}
            >
              {findMuscle(id)?.name ?? id}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <article className={styles.sheet} aria-labelledby="exercise-sheet-title">
      <header className={styles.header}>
        <div>
          <h2 id="exercise-sheet-title">{exercise.name}</h2>
          <p>
            {equipmentLabel(exercise)} · {levelLabel(exercise)}
          </p>
        </div>
        <Button variant="primary" icon="plus" onClick={onAddToRoutine}>
          Agregar a una rutina
        </Button>
      </header>
      <div className={styles.muscles}>
        {muscleList('Músculos principales', exercise.primary)}
        {exercise.secondary.length > 0 && muscleList('También trabajan', exercise.secondary)}
      </div>
      <div className={styles.technique}>
        <section>
          <h3>Cómo se hace</h3>
          <ol>
            {exercise.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
        <section>
          <h3>Errores comunes</h3>
          <ul>
            {exercise.mistakes.map((mistake) => (
              <li key={mistake}>{mistake}</li>
            ))}
          </ul>
        </section>
      </div>
    </article>
  );
}
