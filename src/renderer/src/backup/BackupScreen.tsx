import { useEffect, useRef } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import styles from './BackupScreen.module.css';
import {
  attemptIsFailure,
  BACKUP_LOAD_ERROR_TITLE,
  BACKUP_TITLE,
  backupAttemptText,
  CHANGE_FOLDER_LABEL,
  CHOOSE_FOLDER_LABEL,
  EMPTY_BACKUP_DESCRIPTION,
  EMPTY_BACKUP_TITLE,
  FICTITIOUS_BACKUP_DESCRIPTION,
  FICTITIOUS_BACKUP_TITLE,
  FOLDER_LABEL,
  isFictitiousBackup,
  lastBackupText,
  RETRY_LABEL,
  RUN_BACKUP_LABEL,
  SAVING_LABEL,
} from './backup-view';
import { RestorePanel } from './RestorePanel';
import { RESTORE_FICTITIOUS_NOTE } from './restore-view';
import type { BackupAction, BackupController } from './useBackupStatus';

type BackupScreenProps = { controller: BackupController };

export function BackupScreen({
  controller: { load, busyAction, actionMessage, reload, run },
}: BackupScreenProps) {
  const chooseButtonRef = useRef<HTMLButtonElement>(null);
  const runButtonRef = useRef<HTMLButtonElement>(null);
  const triggeredAction = useRef<BackupAction | null>(null);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (busyAction !== null || triggeredAction.current === null) return;
    const button = triggeredAction.current === 'choose' ? chooseButtonRef : runButtonRef;
    triggeredAction.current = null;
    button.current?.focus();
  }, [busyAction]);

  function trigger(action: BackupAction) {
    triggeredAction.current = action;
    void run(action);
  }

  const isBusy = busyAction !== null;
  const backup = load.status === 'loaded' ? load.backup : null;
  const isFictitious = backup !== null && isFictitiousBackup(backup);
  const hasFolder = backup !== null && backup.folder !== null;
  const attemptText =
    backup === null || attemptIsFailure(backup.lastAttempt)
      ? null
      : backupAttemptText(backup.lastAttempt);

  const chooseButton = (
    <Button
      ref={chooseButtonRef}
      icon="hard-drive"
      isLoading={busyAction === 'choose'}
      loadingLabel={SAVING_LABEL}
      disabled={isBusy}
      onClick={() => trigger('choose')}
    >
      {hasFolder ? CHANGE_FOLDER_LABEL : CHOOSE_FOLDER_LABEL}
    </Button>
  );

  return (
    <section className={styles.screen} aria-labelledby="backup-title">
      <header>
        <h1 id="backup-title">{BACKUP_TITLE}</h1>
      </header>

      {actionMessage && <Notice tone={actionMessage.tone} title={actionMessage.text} />}

      {load.status === 'loading' && <p role="status">Cargando…</p>}

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={BACKUP_LOAD_ERROR_TITLE}
          detail={load.message}
          action={
            <Button icon="refresh-cw" onClick={() => void reload({ showLoading: true })}>
              {RETRY_LABEL}
            </Button>
          }
        />
      )}

      {isFictitious && (
        <EmptyState
          icon="hard-drive"
          title={FICTITIOUS_BACKUP_TITLE}
          description={FICTITIOUS_BACKUP_DESCRIPTION}
        />
      )}

      {backup !== null && !isFictitious && backup.folder === null && (
        <EmptyState
          icon="hard-drive"
          title={EMPTY_BACKUP_TITLE}
          description={EMPTY_BACKUP_DESCRIPTION}
          action={chooseButton}
        />
      )}

      {backup !== null && !isFictitious && backup.folder !== null && (
        <div className={styles.card}>
          <div>
            <p className={styles.label}>{FOLDER_LABEL}</p>
            <p className={styles.folder}>{backup.folder}</p>
          </div>
          <div>
            <p className={styles.lastBackup}>{lastBackupText(backup)}</p>
            {attemptText && <p className={styles.attempt}>{attemptText}</p>}
          </div>
          <div className={styles.actions}>
            {chooseButton}
            <Button
              ref={runButtonRef}
              variant="primary"
              icon="refresh-cw"
              isLoading={busyAction === 'run'}
              loadingLabel={SAVING_LABEL}
              disabled={isBusy}
              onClick={() => trigger('run')}
            >
              {RUN_BACKUP_LABEL}
            </Button>
          </div>
        </div>
      )}

      {isFictitious && <p className={styles.note}>{RESTORE_FICTITIOUS_NOTE}</p>}

      {backup !== null && !isFictitious && (
        <RestorePanel key={`${backup.folder}|${backup.lastBackupOn}`} today={backup.today} />
      )}
    </section>
  );
}
