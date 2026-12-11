import { useEffect } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import styles from './BackupScreen.module.css';
import {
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
import type { BackupController } from './useBackupStatus';

type BackupScreenProps = { controller: BackupController };

export function BackupScreen({
  controller: { load, busyAction, actionMessage, reload, run },
}: BackupScreenProps) {
  useEffect(() => {
    void reload();
  }, [reload]);

  const isBusy = busyAction !== null;
  const backup = load.status === 'loaded' ? load.backup : null;
  const isFictitious = backup !== null && isFictitiousBackup(backup);
  const hasFolder = backup !== null && backup.folder !== null;
  const attemptText = backup === null ? null : backupAttemptText(backup.lastAttempt);

  const chooseButton = (
    <Button
      icon="hard-drive"
      isLoading={busyAction === 'choose'}
      loadingLabel={SAVING_LABEL}
      disabled={isBusy}
      onClick={() => void run('choose')}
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
              variant="primary"
              icon="refresh-cw"
              isLoading={busyAction === 'run'}
              loadingLabel={SAVING_LABEL}
              disabled={isBusy}
              onClick={() => void run('run')}
            >
              {RUN_BACKUP_LABEL}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
