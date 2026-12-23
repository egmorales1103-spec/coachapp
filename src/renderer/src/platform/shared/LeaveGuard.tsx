import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';

type UnsavedWork = {
  hasUnsavedChanges: () => boolean;
  settle: () => Promise<void>;
  save: () => Promise<boolean>;
};

type LeaveGuardController = {
  requestLeave: (leave: () => void) => void;
  watch: (work: UnsavedWork | null) => void;
};

type PendingLeave = { leave: () => void };

const LeaveGuardContext = createContext<LeaveGuardController | null>(null);

export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const workRef = useRef<UnsavedWork | null>(null);
  const [pending, setPending] = useState<PendingLeave | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const requestLeave = useCallback((leave: () => void) => {
    const work = workRef.current;
    if (!work?.hasUnsavedChanges()) {
      leave();
      return;
    }
    void work.settle().then(() => {
      if (work.hasUnsavedChanges()) setPending({ leave });
      else leave();
    });
  }, []);

  const watch = useCallback((work: UnsavedWork | null) => {
    workRef.current = work;
  }, []);

  useEffect(() => {
    function holdWindow(event: BeforeUnloadEvent) {
      if (!workRef.current?.hasUnsavedChanges()) return;
      event.preventDefault();
      requestLeave(() => void window.api.leaveWindow());
    }
    window.addEventListener('beforeunload', holdWindow);
    return () => window.removeEventListener('beforeunload', holdWindow);
  }, [requestLeave]);

  const controller = useMemo(() => ({ requestLeave, watch }), [requestLeave, watch]);

  function leaveNow({ leave }: PendingLeave) {
    workRef.current = null;
    setPending(null);
    leave();
  }

  async function saveAndLeave(target: PendingLeave) {
    setIsSaving(true);
    const isSaved = (await workRef.current?.save()) ?? true;
    setIsSaving(false);
    if (isSaved) leaveNow(target);
    else setPending(null);
  }

  return (
    <LeaveGuardContext.Provider value={controller}>
      {children}
      {pending && (
        <Dialog
          title="Hay cambios sin guardar"
          onClose={() => setPending(null)}
          actions={
            <>
              <Button variant="danger" disabled={isSaving} onClick={() => leaveNow(pending)}>
                Salir sin guardar
              </Button>
              <Button disabled={isSaving} onClick={() => setPending(null)}>
                Seguir editando
              </Button>
              <Button
                variant="primary"
                isLoading={isSaving}
                loadingLabel="Guardando…"
                onClick={() => void saveAndLeave(pending)}
              >
                Guardar y salir
              </Button>
            </>
          }
        >
          <p>Si salís ahora sin guardar, se pierde lo que cambiaste desde la última vez.</p>
        </Dialog>
      )}
    </LeaveGuardContext.Provider>
  );
}

function useLeaveGuard(): LeaveGuardController {
  const controller = useContext(LeaveGuardContext);
  if (!controller) throw new Error('useLeaveGuard necesita LeaveGuardProvider');
  return controller;
}

export const useRequestLeave = () => useLeaveGuard().requestLeave;

export function useUnsavedWork({ hasUnsavedChanges, settle, save }: UnsavedWork) {
  const { watch } = useLeaveGuard();
  useEffect(() => {
    watch({ hasUnsavedChanges, settle, save });
    return () => watch(null);
  }, [hasUnsavedChanges, settle, save, watch]);
}
