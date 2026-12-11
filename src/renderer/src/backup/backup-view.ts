import type { BackupStatus, DailyBackupResult } from '../../../shared/backup';
import type { Result, RuleError } from '../../../shared/result';
import { formatCreatedOn } from '../contacts/contacts-view';

export type BackupNoticeKind = 'no-folder' | 'folder-missing' | 'backup-failed' | 'prune-failed';

export type BackupNoticeAction = 'choose-folder' | 'retry';

export type BackupNoticeView = {
  kind: BackupNoticeKind;
  tone: 'error' | 'warning';
  title: string;
  detail: string | null;
  action: BackupNoticeAction;
  isDismissible: boolean;
};

export type BackupLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; backup: BackupStatus };

export type BackupActionMessage = { tone: 'error' | 'warning'; text: string };

export const BACKUP_TITLE = 'Respaldo';
export const BACKUP_UNREACHABLE_MESSAGE =
  'No se pudo comunicar con la app. Cerrá y volvé a abrirla; si sigue pasando, avisá al soporte.';
export const BACKUP_LOAD_ERROR_TITLE = 'No se pudo leer el estado del respaldo.';
export const NO_BACKUP_YET = 'Todavía no hay copias';
export const FOLDER_NOT_CHOSEN_CODE = 'folder-not-chosen';
export const EMPTY_BACKUP_TITLE = 'Todavía no elegiste dónde guardar tus copias';
export const EMPTY_BACKUP_DESCRIPTION =
  'Elegí una carpeta, de preferencia en una memoria USB o en una carpeta sincronizada. La app guarda una copia diaria al abrirse.';
export const FICTITIOUS_BACKUP_TITLE = 'Con datos ficticios no se respalda';
export const FICTITIOUS_BACKUP_DESCRIPTION =
  'Estás usando el conjunto de datos ficticios de desarrollo. Con tus datos reales, esta sección guarda las copias de respaldo.';
export const CHOOSE_FOLDER_LABEL = 'Elegir carpeta';
export const CHANGE_FOLDER_LABEL = 'Cambiar carpeta';
export const RUN_BACKUP_LABEL = 'Respaldar ahora';
export const RETRY_LABEL = 'Reintentar';
export const SAVING_LABEL = 'Guardando…';
export const CLOSE_NOTICE_LABEL = 'Cerrar aviso';
export const FOLDER_LABEL = 'Carpeta de las copias';

const NO_FOLDER_NOTICE_TITLE = 'Tus datos todavía no tienen copia de respaldo.';
const NO_FOLDER_NOTICE_DETAIL =
  'Elegí una carpeta, de preferencia en una memoria USB, para guardar una copia diaria.';
const FOLDER_MISSING_NOTICE_TITLE = 'No se encuentra la carpeta de las copias de respaldo.';
const BACKUP_FAILED_NOTICE_TITLE = 'No se pudo hacer la copia de respaldo de hoy.';
const PRUNE_FAILED_TEXT = 'Se guardó la copia, pero no se pudieron quitar copias viejas';

export function backupAttemptText(attempt: DailyBackupResult | null): string | null {
  if (attempt === null) return null;
  switch (attempt.outcome) {
    case 'created':
      return attempt.pruneFailed ? PRUNE_FAILED_TEXT : 'Copia guardada';
    case 'already-today':
      return 'Ya hay una copia de hoy';
    case 'disabled-fictitious':
      return FICTITIOUS_BACKUP_TITLE;
    default:
      return attempt.message;
  }
}

export function lastBackupText({ lastBackupOn, today }: BackupStatus): string {
  if (lastBackupOn === null) return NO_BACKUP_YET;
  return `Último respaldo: ${lastBackupOn === today ? 'Hoy' : formatCreatedOn(lastBackupOn)}`;
}

export function isFictitiousBackup({ lastAttempt }: BackupStatus): boolean {
  return lastAttempt?.outcome === 'disabled-fictitious';
}

export function attemptIsFailure(attempt: DailyBackupResult | null): boolean {
  return attempt?.outcome === 'folder-missing' || attempt?.outcome === 'backup-failed';
}

export function backupNoticeView(status: BackupStatus): BackupNoticeView | null {
  const attempt = status.lastAttempt;
  if (isFictitiousBackup(status)) return null;
  if (attempt?.outcome === 'folder-missing') {
    return {
      kind: 'folder-missing',
      tone: 'error',
      title: FOLDER_MISSING_NOTICE_TITLE,
      detail: attempt.message,
      action: 'retry',
      isDismissible: false,
    };
  }
  if (attempt?.outcome === 'backup-failed') {
    return {
      kind: 'backup-failed',
      tone: 'error',
      title: BACKUP_FAILED_NOTICE_TITLE,
      detail: attempt.message,
      action: 'retry',
      isDismissible: false,
    };
  }
  if (status.folder === null) {
    return {
      kind: 'no-folder',
      tone: 'warning',
      title: NO_FOLDER_NOTICE_TITLE,
      detail: NO_FOLDER_NOTICE_DETAIL,
      action: 'choose-folder',
      isDismissible: true,
    };
  }
  if (attempt?.outcome === 'created' && attempt.pruneFailed) {
    return {
      kind: 'prune-failed',
      tone: 'warning',
      title: `${PRUNE_FAILED_TEXT}.`,
      detail: null,
      action: 'retry',
      isDismissible: true,
    };
  }
  return null;
}

export function visibleBackupNotice(
  status: BackupStatus,
  dismissed: readonly BackupNoticeKind[],
): BackupNoticeView | null {
  const view = backupNoticeView(status);
  if (view === null) return null;
  return view.isDismissible && dismissed.includes(view.kind) ? null : view;
}

export function dismissBackupNotice(
  dismissed: readonly BackupNoticeKind[],
  kind: BackupNoticeKind,
): BackupNoticeKind[] {
  return dismissed.includes(kind) ? [...dismissed] : [...dismissed, kind];
}

export function forgetPruneDismissal(dismissed: readonly BackupNoticeKind[]): BackupNoticeKind[] {
  return dismissed.filter((kind) => kind !== 'prune-failed');
}

export function firstErrorMessage(errors: readonly RuleError[], fallback: string): string {
  return errors[0]?.message ?? fallback;
}

export function loadFromResult(result: Result<BackupStatus>): BackupLoad {
  return result.ok
    ? { status: 'loaded', backup: result.value }
    : { status: 'failed', message: firstErrorMessage(result.errors, BACKUP_UNREACHABLE_MESSAGE) };
}

export function actionMessageFromErrors(errors: readonly RuleError[]): BackupActionMessage {
  const [first] = errors;
  if (first === undefined) return { tone: 'error', text: BACKUP_UNREACHABLE_MESSAGE };
  return {
    tone: first.code === FOLDER_NOT_CHOSEN_CODE ? 'warning' : 'error',
    text: first.message,
  };
}
