import type { Exercise } from '../../../../shared/platform/exercises';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { equipmentLabel, levelLabel } from '../routines/exercise-library-view';
import { hasAnimation, StageStatus } from './BodyStage';
import { NO_ANIMATION_MESSAGE } from './body-view';
import styles from './ExerciseDialog.module.css';
import { ExerciseTechnique } from './ExerciseTechnique';
import { useBodyModule } from './use-body-module';

export function ExerciseDialog({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const { state, retry } = useBodyModule();
  const isMissing = state.status === 'ready' && !hasAnimation(state, exercise.id);
  return (
    <Dialog
      title={exercise.name}
      isStage={!isMissing}
      onClose={onClose}
      actions={<Button onClick={onClose}>Cerrar</Button>}
    >
      <div className={isMissing ? undefined : styles.content}>
        {!isMissing && (
          <div className={styles.stage}>
            {state.status === 'ready' ? (
              <state.module.ExerciseViewer exerciseId={exercise.id} />
            ) : (
              <StageStatus state={state} onRetry={retry} />
            )}
          </div>
        )}
        <div className={styles.text}>
          <p>
            {equipmentLabel(exercise)} · {levelLabel(exercise)}
          </p>
          {isMissing && <p>{NO_ANIMATION_MESSAGE}</p>}
          <ExerciseTechnique exercise={exercise} />
        </div>
      </div>
    </Dialog>
  );
}
