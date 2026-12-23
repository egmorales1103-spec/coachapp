import {
  EQUIPMENT,
  EXERCISE_LEVELS,
  type Exercise,
  findExercise,
} from '../../shared/platform/exercises';
import { findMuscle, type MuscleId } from '../../shared/platform/muscles';
import { ExerciseStage } from '../body/BodyStage';
import { Sheet } from '../ui/Sheet';
import styles from './ExerciseSheet.module.css';

export const equipmentNames = (exercise: Exercise): string =>
  exercise.equipment
    .map((id) => EQUIPMENT.find((equipment) => equipment.id === id)?.name ?? '')
    .join(' y ')
    .toLocaleLowerCase('es-CR');

export const levelName = (exercise: Exercise): string =>
  EXERCISE_LEVELS.find(({ id }) => id === exercise.level)?.name ?? '';

const muscleNames = (muscles: readonly MuscleId[]): string =>
  muscles.map((id) => findMuscle(id)?.name ?? '').join(', ');

interface ExerciseSheetProps {
  exerciseId: string;
  note?: string;
  onClose: () => void;
}

export function ExerciseSheet({ exerciseId, note, onClose }: ExerciseSheetProps) {
  const exercise = findExercise(exerciseId);
  if (!exercise) return null;
  return (
    <Sheet title={exercise.name} isWide onClose={onClose}>
      <div className={styles.content}>
        <p className={styles.facts}>
          {levelName(exercise)} · Con {equipmentNames(exercise)}
        </p>
        <div className={styles.stage}>
          <ExerciseStage exerciseId={exercise.id} />
        </div>
        {note && (
          <section className={styles.note}>
            <h3>Lo que te dejó tu coach</h3>
            <p>{note}</p>
          </section>
        )}
        <section>
          <h3>Cómo se hace</h3>
          <ol className={styles.steps}>
            {exercise.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
        <section>
          <h3>Errores comunes</h3>
          <ul className={styles.mistakes}>
            {exercise.mistakes.map((mistake) => (
              <li key={mistake}>{mistake}</li>
            ))}
          </ul>
        </section>
        <section>
          <h3>Músculos</h3>
          <dl className={styles.muscles}>
            <dt>Principales</dt>
            <dd>{muscleNames(exercise.primary)}</dd>
            <dt>También ayudan</dt>
            <dd>{muscleNames(exercise.secondary)}</dd>
          </dl>
        </section>
      </div>
    </Sheet>
  );
}
