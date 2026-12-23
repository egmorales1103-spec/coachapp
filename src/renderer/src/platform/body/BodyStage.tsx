import type { MuscleId } from '../../../../shared/platform/muscles';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import styles from './BodyStage.module.css';
import { VIEWER_FAILED_DETAIL, VIEWER_FAILED_TITLE } from './body-view';
import { type BodyModuleState, useBodyModule } from './use-body-module';

type BodyStageProps = {
  state: BodyModuleState;
  exerciseId: string | null;
  selectedMuscle: MuscleId | null;
  onSelectMuscle: (muscle: MuscleId | null) => void;
  onRetry: () => void;
};

export const hasAnimation = (state: BodyModuleState, exerciseId: string): boolean =>
  state.status === 'ready' && state.module.animatedExerciseIds.includes(exerciseId);

function StageStatus({ state, onRetry }: { state: BodyModuleState; onRetry: () => void }) {
  if (state.status !== 'failed') return <p className={styles.loading}>Preparando el cuerpo…</p>;
  return (
    <div className={styles.failure}>
      <Notice
        tone="warning"
        title={VIEWER_FAILED_TITLE}
        detail={VIEWER_FAILED_DETAIL}
        action={
          <Button icon="refresh-cw" onClick={onRetry}>
            Reintentar
          </Button>
        }
      />
    </div>
  );
}

export function BodyStage({
  state,
  exerciseId,
  selectedMuscle,
  onSelectMuscle,
  onRetry,
}: BodyStageProps) {
  if (state.status !== 'ready') return <StageStatus state={state} onRetry={onRetry} />;
  const { BodyViewer, ExerciseViewer } = state.module;
  return exerciseId !== null && hasAnimation(state, exerciseId) ? (
    <ExerciseViewer exerciseId={exerciseId} />
  ) : (
    <BodyViewer selectedMuscle={selectedMuscle} onSelectMuscle={onSelectMuscle} />
  );
}

export function ExerciseStage({ exerciseId }: { exerciseId: string }) {
  const { state, retry } = useBodyModule();
  if (state.status !== 'ready') return <StageStatus state={state} onRetry={retry} />;
  return <state.module.ExerciseViewer exerciseId={exerciseId} />;
}
