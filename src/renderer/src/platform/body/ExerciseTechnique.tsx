import type { Exercise } from '../../../../shared/platform/exercises';
import styles from './ExerciseTechnique.module.css';

export function ExerciseTechnique({ exercise }: { exercise: Exercise }) {
  return (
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
  );
}
