import type {
  RestoreCandidateView,
  RestoreCopyKind,
  RestoreCopyProblem,
} from '../../../shared/restore';
import type { Result, RuleError } from '../../../shared/result';
import { dateParts, parseIsoDate } from '../../../shared/rules/date';
import { formatCreatedOn } from '../contacts/contacts-view';
import { BACKUP_UNREACHABLE_MESSAGE } from './backup-view';

export type RestoreMessage = { tone: 'error' | 'neutral'; text: string };

export type RestoreListLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; copies: RestoreCandidateView[] };

export type ProtectionTag = {
  tone: 'neutral' | 'info' | 'danger';
  text: string;
};

export type UnlockOutcome =
  | { status: 'opened'; copy: RestoreCandidateView }
  | { status: 'gone'; message: string }
  | { status: 'refused'; message: string };

export type ConfirmationView = {
  title: string;
  lines: string[];
};

export const RESTORE_TITLE = 'Restaurar una copia';
export const RESTORE_INTRO =
  'Volvé tus datos a como estaban en una copia de respaldo. Elegí la copia y confirmá.';
export const RESTORE_TABLE_LABEL = 'Copias para restaurar';
export const RESTORE_TABLE_HEADERS = ['Fecha', 'Tipo', 'Versión', 'Contactos', 'Cobros', 'Acción'];
export const RESTORE_ROW_LABEL = 'Restaurar';
export const SEARCH_COPY_LABEL = 'Buscar otra copia…';
export const SEARCHING_COPY_LABEL = 'Buscando…';
export const CONFIRM_RESTORE_LABEL = 'Restaurar y reiniciar';
export const CANCEL_RESTORE_LABEL = 'Cancelar';
export const RESTORING_LABEL = 'Restaurando…';
export const RESTORING_DETAIL = 'No cierres la app. Se va a reiniciar sola.';
export const RESTORED_LABEL = 'Datos restaurados. La app se está reiniciando…';
export const RESTORE_LIST_LOADING = 'Cargando las copias…';
export const RESTORE_LIST_ERROR_TITLE = 'No se pudo leer la lista de copias.';
export const RESTORE_RETRY_LABEL = 'Reintentar';
export const EMPTY_RESTORE_TITLE = 'No hay copias para restaurar';
export const EMPTY_RESTORE_DESCRIPTION =
  'Las copias diarias se guardan en la carpeta de respaldo que elegiste. Si tenés una copia en otro lugar, buscala.';
export const UNKNOWN_DATE_TEXT = 'Fecha desconocida';
export const UNKNOWN_VALUE_TEXT = '—';
export const RESTORE_STALLED_MESSAGE =
  'No se recibió respuesta de la restauración. Tus datos pueden no haberse cambiado: revisalos y, si la app no se reinicia sola, cerrala y volvela a abrir.';
export const RESTORE_FICTITIOUS_NOTE = 'Con datos ficticios no se restaura.';
export const RESTORE_FILE_NOT_CHOSEN_CODE = 'restore-file-not-chosen';
export const RESTORE_ID_INVALID_CODE = 'restore-id-invalid';
export const RESTORE_STALL_TIMEOUT_MS = 8000;
export const UNENCRYPTED_TAG_TEXT = 'Sin cifrar';
export const NEEDS_SECRET_TAG_TEXT = 'Necesita la contraseña de ese día';
export const MISSING_KEY_FILE_TAG_TEXT = 'Le falta su archivo de clave';
export const OPEN_COPY_LABEL = 'Abrir copia';
export const OPENING_COPY_LABEL = 'Abriendo…';
export const SHOW_SECRET_LABEL = 'Mostrar';
export const SECRET_REQUIRED_MESSAGE =
  'Escribí la contraseña o el código de recuperación de esa copia.';
export const PASSWORD_UNCHANGED_LINE = 'Tu contraseña de hoy no cambia.';
export const UNENCRYPTED_COPY_LINE =
  'Esta copia no está cifrada; al restaurarla queda cifrada con tu contraseña.';

const KIND_LABELS: Record<RestoreCopyKind, string> = {
  daily: 'Diaria',
  'pre-migration': 'Antes de actualizar',
  'pre-restore': 'Antes de restaurar',
  external: 'Otra copia',
};

const PROBLEM_TEXTS: Record<RestoreCopyProblem, string> = {
  'newer-version': 'Es de una versión más nueva de la app',
  unreadable: 'No se puede leer',
  'too-large': 'Es demasiado grande para abrirla',
};

const OPEN_PROBLEM_MESSAGES: Record<RestoreCopyProblem, string> = {
  unreadable:
    'No se pudo leer la copia. Si está en una memoria USB, conectala; si está abierta en otro programa, cerralo. Se volvió a cargar la lista; si no aparece, usá «Buscar otra copia…».',
  'newer-version':
    'La copia es de una versión más nueva de la app. Actualizá la app antes de restaurarla.',
  'too-large': 'La copia es demasiado grande para abrirla desde la app.',
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function kindLabel(kind: RestoreCopyKind): string {
  return KIND_LABELS[kind];
}

export function problemText(problem: RestoreCopyProblem): string {
  return PROBLEM_TEXTS[problem];
}

export function isSelectable(copy: RestoreCandidateView): boolean {
  return copy.problem === null && copy.protection !== 'missing-key-file';
}

export function isLocked(copy: RestoreCandidateView): boolean {
  return copy.protection === 'needs-secret' && copy.schemaVersion === null && copy.problem === null;
}

export function protectionTag(copy: RestoreCandidateView): ProtectionTag | null {
  if (copy.protection === 'unencrypted') return { tone: 'neutral', text: UNENCRYPTED_TAG_TEXT };
  if (copy.protection === 'missing-key-file') {
    return { tone: 'danger', text: MISSING_KEY_FILE_TAG_TEXT };
  }
  return isLocked(copy) ? { tone: 'info', text: NEEDS_SECRET_TAG_TEXT } : null;
}

export function secretFieldLabel(copy: RestoreCandidateView): string {
  const date = copy.date === null ? 'de esa copia' : `del ${formatCreatedOn(copy.date)}`;
  return `Contraseña o código de recuperación ${date}`;
}

function daysBetween(from: string, to: string): number | null {
  const parsedFrom = parseIsoDate(from);
  const parsedTo = parseIsoDate(to);
  if (!parsedFrom.ok || !parsedTo.ok) return null;
  const start = dateParts(parsedFrom.value);
  const end = dateParts(parsedTo.value);
  return Math.round(
    (Date.UTC(end.year, end.month - 1, end.day) -
      Date.UTC(start.year, start.month - 1, start.day)) /
      MS_PER_DAY,
  );
}

export function relativeDaysText(date: string, today: string): string | null {
  const days = daysBetween(date, today);
  if (days === null || days < 0) return null;
  if (days === 0) return 'hoy';
  if (days === 1) return 'ayer';
  return `hace ${days} días`;
}

export function copyDateText(date: string | null, today: string): string {
  if (date === null) return UNKNOWN_DATE_TEXT;
  const relative = relativeDaysText(date, today);
  const formatted = formatCreatedOn(date);
  return relative === null ? formatted : `${formatted} (${relative})`;
}

export function countText(count: number | null): string {
  return count === null ? UNKNOWN_VALUE_TEXT : String(count);
}

export function versionText(version: number | null): string {
  return version === null ? UNKNOWN_VALUE_TEXT : String(version);
}

export function rowActionLabel(copy: RestoreCandidateView): string {
  const date = copy.date === null ? 'de fecha desconocida' : `del ${formatCreatedOn(copy.date)}`;
  return `Restaurar la copia ${kindLabel(copy.kind).toLowerCase()} ${date}`;
}

export function latestKnownSchemaVersion(copies: readonly RestoreCandidateView[]): number | null {
  const versions = copies.flatMap((copy) =>
    copy.schemaVersion === null ? [] : [copy.schemaVersion],
  );
  return versions.length === 0 ? null : Math.max(...versions);
}

export function isOlderVersion(copy: RestoreCandidateView, latestKnown: number | null): boolean {
  return copy.schemaVersion !== null && latestKnown !== null && copy.schemaVersion < latestKnown;
}

export function withExternalCopy(
  listed: readonly RestoreCandidateView[],
  external: RestoreCandidateView | null,
): RestoreCandidateView[] {
  return external === null ? [...listed] : [...listed, external];
}

export function replaceCopy(
  copies: readonly RestoreCandidateView[],
  updated: RestoreCandidateView,
): RestoreCandidateView[] {
  return copies.map((copy) => (copy.id === updated.id ? updated : copy));
}

export function confirmationView(
  copy: RestoreCandidateView,
  today: string,
  latestKnownVersion: number | null,
): ConfirmationView {
  const when =
    copy.date === null ? 'esta copia, de fecha desconocida' : copyDateText(copy.date, today);
  const lines = [
    copy.date === null
      ? 'Todo lo que anotaste después de que se hizo esa copia se va a perder.'
      : 'Todo lo que anotaste después de esa fecha se va a perder.',
    'Antes se guarda una copia de tus datos de hoy; la vas a ver en esta lista como «Antes de restaurar».',
    'La app se va a reiniciar.',
  ];
  if (copy.protection === 'needs-secret') lines.push(PASSWORD_UNCHANGED_LINE);
  if (copy.protection === 'unencrypted') lines.push(UNENCRYPTED_COPY_LINE);
  if (isOlderVersion(copy, latestKnownVersion)) {
    lines.push(
      'Esta copia es de una versión anterior de la app: al abrirla se va a actualizar y se guarda una copia antes.',
    );
  }
  return { title: `Vas a volver tus datos a ${when}`, lines };
}

export function restoreMessageFromErrors(errors: readonly RuleError[]): RestoreMessage {
  const [first] = errors;
  if (first === undefined) return { tone: 'error', text: BACKUP_UNREACHABLE_MESSAGE };
  return {
    tone: first.code === RESTORE_FILE_NOT_CHOSEN_CODE ? 'neutral' : 'error',
    text: first.message,
  };
}

export function isRestoreRefusal(errors: readonly RuleError[]): boolean {
  return errors.some((error) => error.code.startsWith('restore-'));
}

export function listFromResult(result: Result<RestoreCandidateView[]>): RestoreListLoad {
  if (result.ok) return { status: 'loaded', copies: result.value };
  return {
    status: 'failed',
    message: result.errors[0]?.message ?? BACKUP_UNREACHABLE_MESSAGE,
  };
}

const EXTERNAL_GONE_CODES: readonly string[] = [RESTORE_ID_INVALID_CODE, 'restore-copy-not-found'];

export function shouldForgetExternalCopy(errors: readonly RuleError[]): boolean {
  return errors.some((error) => EXTERNAL_GONE_CODES.includes(error.code));
}

export function unlockOutcome(result: Result<RestoreCandidateView>): UnlockOutcome {
  if (result.ok) {
    const { problem } = result.value;
    if (problem === null) return { status: 'opened', copy: result.value };
    return { status: 'gone', message: OPEN_PROBLEM_MESSAGES[problem] };
  }
  return {
    status: shouldForgetExternalCopy(result.errors) ? 'gone' : 'refused',
    message: restoreMessageFromErrors(result.errors).text,
  };
}
