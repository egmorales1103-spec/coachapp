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

type BackupNoticeProps = { controller: BackupController };

export function BackupNotice({
  controller: { load, busyAction, actionMessage, dismissed, run, dismiss },
}: BackupNoticeProps) {
  if (load.status !== 'loaded') return null;
  const view = visibleBackupNotice(load.backup, dismissed);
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
              icon={isChoosing ? 'hard-drive' : 'refresh-cw'}
              isLoading={busyAction === (isChoosing ? 'choose' : 'run')}
              loadingLabel={SAVING_LABEL}
              disabled={busyAction !== null}
              onClick={() => void run(isChoosing ? 'choose' : 'run')}
            >
              {isChoosing ? CHOOSE_FOLDER_LABEL : RETRY_LABEL}
            </Button>
            {view.isDismissible && (
              <Button onClick={() => dismiss(view.kind)}>{CLOSE_NOTICE_LABEL}</Button>
            )}
          </div>
        }
      >
        {actionMessage && <p className={styles.actionMessage}>{actionMessage.text}</p>}
      </Notice>
    </div>
  );
}
