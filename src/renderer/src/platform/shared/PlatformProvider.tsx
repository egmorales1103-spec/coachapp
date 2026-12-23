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
import type { PlatformStatus } from '../../../../shared/platform/coach-ipc';
import type { Result } from '../../../../shared/result';
import { SYNC_FAILED_MESSAGE } from '../status/sync-view';
import { platformApi } from './platform-api';
import { type Outcome, request } from './request';

type PlatformController = {
  status: PlatformStatus | null;
  failure: string | null;
  isSyncing: boolean;
  isClientAccessEnabled: boolean;
  sync: () => Promise<void>;
  renameCoach: (name: string) => Promise<Outcome<PlatformStatus>>;
};

const PlatformContext = createContext<PlatformController | null>(null);

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const isSyncingRef = useRef(false);

  const applyOutcome = useCallback((outcome: Outcome<PlatformStatus>) => {
    if (outcome.ok) setStatus(outcome.value);
    setFailure(outcome.ok ? null : outcome.message);
  }, []);

  useEffect(() => {
    let isCurrent = true;
    const applyResult = async (call: () => Promise<Result<PlatformStatus>>) => {
      const outcome = await request(call, SYNC_FAILED_MESSAGE);
      if (isCurrent) applyOutcome(outcome);
    };
    void applyResult(() => platformApi.getPlatformStatus());
    const unsubscribe = platformApi.onPlatformStatus?.((result) => {
      void applyResult(() => Promise.resolve(result));
    });
    return () => {
      isCurrent = false;
      unsubscribe?.();
    };
  }, [applyOutcome]);

  const sync = useCallback(async () => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    setIsSyncing(true);
    applyOutcome(await request(() => platformApi.syncPlatform(), SYNC_FAILED_MESSAGE));
    isSyncingRef.current = false;
    setIsSyncing(false);
  }, [applyOutcome]);

  const renameCoach = useCallback(async (name: string) => {
    const outcome = await request(
      () => platformApi.renameCoach({ name }),
      'No se pudo guardar tu nombre. Intentá de nuevo.',
    );
    if (outcome.ok) setStatus(outcome.value);
    return outcome;
  }, []);

  const controller = useMemo(
    () => ({
      status,
      failure,
      isSyncing,
      isClientAccessEnabled: status?.isEnabled === true,
      sync,
      renameCoach,
    }),
    [status, failure, isSyncing, sync, renameCoach],
  );

  return <PlatformContext.Provider value={controller}>{children}</PlatformContext.Provider>;
}

export function usePlatform(): PlatformController {
  const controller = useContext(PlatformContext);
  if (!controller) throw new Error('usePlatform necesita PlatformProvider');
  return controller;
}
