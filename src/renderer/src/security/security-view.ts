import type { Result, RuleError } from '../../../shared/result';
import type { SecurityState } from '../../../shared/security';

export const STATE_TIME_LIMIT_MS = 10_000;
export const UNLOCK_TIME_LIMIT_MS = 30_000;

export const LOADING_LABEL = 'Cargando…';
export const RETRY_LABEL = 'Reintentar';
export const LOSS_WARNING =
  'Si perdés la contraseña y el código de recuperación, perdés tus datos: nadie puede recuperarlos, tampoco Master Solution.';
export const START_FAILED_TITLE = 'No se pudo iniciar la app.';
export const UNREACHABLE_MESSAGE =
  'La app no respondió. Volvé a intentarlo; si sigue igual, cerrala y volvela a abrir.';

export const UNLOCK_TITLE = 'Tus datos están protegidos';
export const UNLOCK_DESCRIPTION = 'Escribí tu contraseña para abrirlos.';
export const PASSWORD_LABEL = 'Contraseña';
export const SHOW_PASSWORD_LABEL = 'Mostrar';
export const HIDE_PASSWORD_LABEL = 'Ocultar';
export const UNLOCK_LABEL = 'Abrir';
export const CHECKING_LABEL = 'Comprobando…';
export const PASSWORD_REQUIRED_MESSAGE = 'Escribí tu contraseña.';

export const MISSING_KEY_TITLE = 'Falta el archivo de clave';
export const MISSING_KEY_DESCRIPTION =
  'Tus datos están cifrados y no se encuentra el archivo de clave que los abre. No se borró nada.';
export const MISSING_KEY_HELP =
  'Sirve el archivo .clave de cualquier copia de respaldo de esta instalación, con la contraseña del día de esa copia.';
export const CHOOSE_KEY_FILE_LABEL = 'Buscar archivo de clave…';
export const CHOOSING_KEY_FILE_LABEL = 'Buscando…';
export const CHOSEN_KEY_FILE_GONE_MESSAGE =
  'El archivo de clave que elegiste ya no está. Volvé a buscarlo.';
export const CHOSEN_KEY_FILE_UNREAD_MESSAGE =
  'No se pudo leer el archivo elegido. Volvé a buscarlo.';

export const PENDING_CREATION_TITLE = 'Todavía no podés crear tu contraseña';
export const PENDING_CREATION_DESCRIPTION =
  'Esta versión de la app no tiene la pantalla para crearla, así que no se puede entrar. No se cambió ningún dato. Cerrá la app y usá una versión más nueva.';

export type GateScreen = 'app' | 'unlock' | 'missing-key-file' | 'pending-creation';

const SCREENS: Record<SecurityState['status'], GateScreen> = {
  unlocked: 'app',
  fictitious: 'app',
  unlock: 'unlock',
  'missing-key-file': 'missing-key-file',
  create: 'pending-creation',
  'protect-existing': 'pending-creation',
};

export const screenFor = (status: SecurityState['status']): GateScreen => SCREENS[status];

export type GateLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; state: SecurityState };

export function gateLoadFrom(result: Result<SecurityState>): GateLoad {
  if (result.ok) return { status: 'loaded', state: result.value };
  return { status: 'failed', message: messageFrom(result.errors) };
}

export function messageFrom(errors: readonly RuleError[]): string {
  return errors[0]?.message ?? UNREACHABLE_MESSAGE;
}

const RETRYABLE_CODES: readonly string[] = [
  'encryption-not-enough-space',
  'encryption-failed',
  'key-derivation-failed',
  'key-file-unreadable',
  'key-file-write-failed',
];

export interface UnlockFailure {
  message: string;
  clearsPassword: boolean;
  isRetryable: boolean;
  isKeyFileGone: boolean;
  isOnlyWait: boolean;
}

export function unlockFailureFrom(errors: readonly RuleError[]): UnlockFailure {
  const code = errors[0]?.code ?? '';
  const isOnlyWait = code === 'too-many-attempts';
  return {
    message: messageFrom(errors),
    clearsPassword: code === 'wrong-password' || isOnlyWait,
    isRetryable: RETRYABLE_CODES.includes(code),
    isKeyFileGone: code === 'key-file-not-chosen',
    isOnlyWait,
  };
}

export const UNREACHABLE_FAILURE: UnlockFailure = {
  message: UNREACHABLE_MESSAGE,
  clearsPassword: false,
  isRetryable: true,
  isKeyFileGone: false,
  isOnlyWait: false,
};

export function chooseKeyFileMessage(errors: readonly RuleError[]): string | null {
  const code = errors[0]?.code;
  if (code === 'key-file-not-chosen') return null;
  if (code === 'wrong-state') return CHOSEN_KEY_FILE_UNREAD_MESSAGE;
  return messageFrom(errors);
}

export function secondsLeft(blockedUntil: number, now: number): number {
  return Math.max(0, Math.ceil((blockedUntil - now) / 1000));
}

export function waitMessage(seconds: number): string {
  const unit = seconds === 1 ? 'Falta 1 segundo' : `Faltan ${seconds} segundos`;
  return `Hubo demasiados intentos seguidos. ${unit} para volver a probar.`;
}

export function withTimeLimit<T>(request: Promise<T>, limitMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(UNREACHABLE_MESSAGE)), limitMs);
    request.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
