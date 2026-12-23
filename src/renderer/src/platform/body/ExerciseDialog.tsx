import type { Exercise } from '../../../../shared/platform/exercises';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { equipmentLabel, levelLabel } from '../routines/exercise-library-view';
import { ExerciseStage } from './BodyStage';
import styles from './ExerciseDialog.module.css';
import { ExerciseTechnique } from './ExerciseTechnique';

export function ExerciseDialog({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  return (
    <Dialog
      title={exercise.name}
      isStage
      onClose={onClose}
      actions={<Button onClick={onClose}>Cerrar</Button>}
    >
      <div className={styles.content}>
        <div className={styles.stage}>
          <ExerciseStage exerciseId={exercise.id} />
        </div>
        <div className={styles.text}>
          <p>
            {equipmentLabel(exercise)} · {levelLabel(exercise)}
          </p>
          <ExerciseTechnique exercise={exercise} />
        </div>
      </div>
    </Dialog>
  );
}
