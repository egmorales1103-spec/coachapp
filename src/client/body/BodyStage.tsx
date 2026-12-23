import { Component, type ReactNode } from 'react';
import type { MuscleId } from '../../shared/platform/muscles';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import styles from './BodyStage.module.css';
import { useBodyModule } from './use-body-module';

function StageNote({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.note}>
      <Icon name="person-standing" size={28} />
      <p>{children}</p>
      {action}
    </div>
  );
}

class ViewerBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError(): { hasFailed: boolean } {
    return { hasFailed: true };
  }

  override render() {
    return this.state.hasFailed ? (
      <StageNote>Este dispositivo no pudo mostrar la vista 3D.</StageNote>
    ) : (
      this.props.children
    );
  }
}

interface BodyStageProps {
  selectedMuscle: MuscleId | null;
  onSelectMuscle: (muscle: MuscleId | null) => void;
}

export function BodyStage(props: BodyStageProps) {
  const state = useBodyModule();
  if (state.status === 'missing') return null;
  if (state.status === 'loading') return <StageNote>Cargando la figura…</StageNote>;
  if (state.status === 'failed') {
    return (
      <StageNote action={<Button onClick={state.retry}>Probar de nuevo</Button>}>
        No se pudo cargar la figura. La lista de abajo funciona igual.
      </StageNote>
    );
  }
  const { BodyViewer } = state.module;
  if (!BodyViewer) return null;
  return (
    <div className={styles.body}>
      <ViewerBoundary>
        <BodyViewer {...props} />
      </ViewerBoundary>
    </div>
  );
}

export function ExerciseStage({ exerciseId }: { exerciseId: string }) {
  const state = useBodyModule();
  if (state.status === 'loading') {
    return (
      <div className={styles.exercise}>
        <StageNote>Cargando la animación…</StageNote>
      </div>
    );
  }
  const module = state.status === 'ready' ? state.module : null;
  const hasAnimation = module?.animatedExerciseIds?.includes(exerciseId) ?? false;
  const ExerciseViewer = module?.ExerciseViewer;
  if (state.status === 'failed') {
    return (
      <div className={styles.exercise}>
        <StageNote action={<Button onClick={state.retry}>Probar de nuevo</Button>}>
          No se pudo cargar la animación. Seguí los pasos de abajo.
        </StageNote>
      </div>
    );
  }
  if (!ExerciseViewer || !hasAnimation) {
    return (
      <p className={styles.missing}>
        <Icon name="info" size={18} />
        Este ejercicio todavía no tiene animación. Seguí los pasos.
      </p>
    );
  }
  return (
    <div className={styles.exercise}>
      <ViewerBoundary>
        <ExerciseViewer exerciseId={exerciseId} />
      </ViewerBoundary>
    </div>
  );
}
