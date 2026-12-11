import { useCallback, useEffect, useRef, useState } from 'react';
import type { BackupStatus } from '../../../shared/backup';
import type { Result } from '../../../shared/result';
import {
  actionMessageFromErrors,
  BACKUP_UNREACHABLE_MESSAGE,
  type BackupActionMessage,
  type BackupLoad,
  type BackupNoticeKind,
  dismissBackupNotice,
  forgetPruneDismissal,
  loadFromResult,
} from './backup-view';

export type BackupAction = 'run' | 'choose';

export type BackupController = {
  load: BackupLoad;
  knownStatus: BackupStatus | null;
  busyAction: BackupAction | null;
  actionMessage: BackupActionMessage | null;
  dismissed: readonly BackupNoticeKind[];
  reload: (options?: { showLoading: boolean }) => Promise<void>;
  run: (action: BackupAction) => Promise<void>;
  dismiss: (kind: BackupNoticeKind) => void;
};

export function useBackupStatus(): BackupController {
  const [load, setLoad] = useState<BackupLoad>({ status: 'loading' });
  const [knownStatus, setKnownStatus] = useState<BackupStatus | null>(null);
  const [busyAction, setBusyAction] = useState<BackupAction | null>(null);
  const [actionMessage, setActionMessage] = useState<BackupActionMessage | null>(null);
  const [dismissed, setDismissed] = useState<readonly BackupNoticeKind[]>([]);
  const isBusyRef = useRef(false);
  const epoch = useRef(0);

  const applyLoad = useCallback((next: BackupLoad) => {
    setLoad(next);
    if (next.status === 'loaded') setKnownStatus(next.backup);
  }, []);

  const reload = useCallback(
    async (options?: { showLoading: boolean }) => {
      const ticket = ++epoch.current;
      setActionMessage(null);
      if (options?.showLoading) setLoad({ status: 'loading' });
      let next: BackupLoad;
      try {
        next = loadFromResult(await window.api.getBackupStatus());
      } catch {
        next = { status: 'failed', message: BACKUP_UNREACHABLE_MESSAGE };
      }
      if (ticket === epoch.current) applyLoad(next);
    },
    [applyLoad],
  );

  useEffect(() => {
    void reload();
    return window.api.onGenerationReport(() => {
      void reload();
    });
  }, [reload]);

  const run = useCallback(
    async (action: BackupAction) => {
      if (isBusyRef.current) return;
      isBusyRef.current = true;
      epoch.current += 1;
      setBusyAction(action);
      setActionMessage(null);
      setDismissed(forgetPruneDismissal);
      let result: Result<BackupStatus>;
      try {
        result =
          action === 'run'
            ? await window.api.runBackupNow()
            : await window.api.chooseBackupFolder();
      } catch {
        epoch.current += 1;
        setActionMessage({ tone: 'error', text: BACKUP_UNREACHABLE_MESSAGE });
        isBusyRef.current = false;
        setBusyAction(null);
        return;
      }
      epoch.current += 1;
      if (result.ok) applyLoad({ status: 'loaded', backup: result.value });
      else setActionMessage(actionMessageFromErrors(result.errors));
      isBusyRef.current = false;
      setBusyAction(null);
    },
    [applyLoad],
  );

  const dismiss = useCallback((kind: BackupNoticeKind) => {
    setDismissed((current) => dismissBackupNotice(current, kind));
  }, []);

  return { load, knownStatus, busyAction, actionMessage, dismissed, reload, run, dismiss };
}
