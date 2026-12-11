import { useEffect, useRef } from 'react';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import styles from './BackupNotice.module.css';
import {
  CHOOSE_FOLDER_LABEL,
  CLOSE_NOTICE_LABEL,
  RETRY_LABEL,
  SAVING_LABEL,
  visibleBackupNotice,
} from './backup-view';
import type { BackupController } from './useBackupStatus';

type BackupNoticeProps = { controller: BackupController; showActionMessage: boolean };

export function BackupNotice({
  controller: { knownStatus, busyAction, actionMessage, dismissed, run, dismiss },
  showActionMessage,
}: BackupNoticeProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasTriggeredHere = useRef(false);

  useEffect(() => {
    if (busyAction === null && wasTriggeredHere.current) {
      wasTriggeredHere.current = false;
      buttonRef.current?.focus();
    }
  }, [busyAction]);

  if (knownStatus === null) return null;
  const view = visibleBackupNotice(knownStatus, dismissed);
  if (view === null) return null;

  const isChoosing = view.action === 'choose-folder';

  return (
    <div className={styles.backupNotice}>
      <Notice
        tone={view.tone}
        title={view.title}
        detail={view.detail}
        action={
          <div className={styles.actions}>
            <Button
              ref={buttonRef}
              icon={isChoosing ? 'hard-drive' : 'refresh-cw'}
              isLoading={busyAction === (isChoosing ? 'choose' : 'run')}
              loadingLabel={SAVING_LABEL}
              disabled={busyAction !== null}
              onClick={() => {
                wasTriggeredHere.current = true;
                void run(isChoosing ? 'choose' : 'run');
              }}
            >
              {isChoosing ? CHOOSE_FOLDER_LABEL : RETRY_LABEL}
            </Button>
            {view.isDismissible && (
              <Button onClick={() => dismiss(view.kind)}>{CLOSE_NOTICE_LABEL}</Button>
            )}
          </div>
        }
      >
        {showActionMessage && actionMessage && (
          <p className={styles.actionMessage}>{actionMessage.text}</p>
        )}
      </Notice>
    </div>
  );
}
