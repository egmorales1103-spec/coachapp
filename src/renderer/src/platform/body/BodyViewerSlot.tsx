import { type ComponentType, useCallback, useEffect, useState } from 'react';
import type { MuscleId } from '../../../../shared/platform/muscles';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import styles from './BodyViewerSlot.module.css';
import { VIEWER_FAILED_DETAIL, VIEWER_FAILED_TITLE } from './body-view';

export type BodyViewerProps = {
  selectedMuscle: MuscleId | null;
  onSelectMuscle: (muscle: MuscleId | null) => void;
};

type BodyModule = { BodyViewer: ComponentType<BodyViewerProps> };

type ViewerState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; Viewer: ComponentType<BodyViewerProps> };

const bodyModules = import.meta.glob<BodyModule>('../../../../body/index.{ts,tsx}');
const [loadBodyModule] = Object.values(bodyModules);

export const HAS_BODY_VIEWER = loadBodyModule !== undefined;

export function BodyViewerSlot(props: BodyViewerProps) {
  const [state, setState] = useState<ViewerState>({ status: 'loading' });

  const load = useCallback(async () => {
    if (!loadBodyModule) return;
    setState({ status: 'loading' });
    try {
      const { BodyViewer } = await loadBodyModule();
      setState({ status: 'ready', Viewer: BodyViewer });
    } catch {
      setState({ status: 'failed' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!HAS_BODY_VIEWER) return null;
  if (state.status === 'failed') {
    return (
      <Notice
        tone="warning"
        title={VIEWER_FAILED_TITLE}
        detail={VIEWER_FAILED_DETAIL}
        action={
          <Button icon="refresh-cw" onClick={() => void load()}>
            Reintentar
          </Button>
        }
      />
    );
  }

  return (
    <div className={styles.viewer} aria-busy={state.status === 'loading' || undefined}>
      {state.status === 'loading' ? <p>Cargando el cuerpo en 3D…</p> : <state.Viewer {...props} />}
    </div>
  );
}
