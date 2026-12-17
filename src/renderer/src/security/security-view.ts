import type { Result, RuleError } from '../../../shared/result';
import {
  checkNewPassword,
  normalizeRecoveryCode,
  PASSWORD_MIN_LENGTH,
  RECOVERY_CODE_GROUP_LENGTH,
  RECOVERY_CODE_LENGTH,
} from '../../../shared/rules/password';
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

export const BACK_LABEL = 'Volver';
export const CONTINUE_LABEL = 'Continuar';
export const PREPARING_LABEL = 'Preparando…';

export const CREATE_INTRO_TITLE = 'Protegé tus datos';
export const CREATE_INTRO_DESCRIPTION =
  'Tus datos se van a proteger con una contraseña y un código de recuperación.';
export const CREATE_LOSS_NOTICE =
  'Si perdés los dos, perdés tus datos: nadie puede recuperarlos, tampoco Master Solution.';
export const PROTECT_EXISTING_NOTICE =
  'Los datos que ya cargaste se van a cifrar. Las copias de respaldo anteriores quedan sin cifrar hasta que las nuevas las reemplacen.';
export const START_LABEL = 'Empezar';

export const CREATE_PASSWORD_TITLE = 'Creá tu contraseña';
export const NEW_PASSWORD_TITLE = 'Creá una contraseña nueva';
export const NEW_PASSWORD_DESCRIPTION = 'La vas a escribir cada vez que abras la app.';
export const REPEAT_PASSWORD_LABEL = 'Repetí la contraseña';
export const PASSWORD_RULE = `Al menos ${PASSWORD_MIN_LENGTH} caracteres.`;

export const CREATE_CODE_TITLE = 'Anotá tu código de recuperación';
export const NEW_CODE_TITLE = 'Anotá tu código nuevo';
export const CODE_DESCRIPTION = 'Anotalo en papel y guardalo lejos de la computadora.';
export const CODE_LIST_LABEL = 'Código de recuperación';
export const CODE_NOTED_LABEL = 'Ya lo anoté en papel';
export const OLD_CODE_NOTICE =
  'Tu código anterior deja de servir. Anotá el nuevo y tirá el papel viejo.';
export const OLD_CODE_NOTICE_DETAIL =
  'El cambio se hace al tocar «Guardar y abrir». Hasta entonces, no tires el papel viejo.';

export const CREATE_CONFIRM_TITLE = 'Escribí el código para confirmar';
export const NEW_CONFIRM_TITLE = 'Escribí el código nuevo para confirmar';
export const CONFIRM_DESCRIPTION = 'Copialo de tu papel, completo.';
export const CONFIRM_CODE_LABEL = 'Código que anotaste';
export const PROTECT_LABEL = 'Proteger mis datos';
export const PROTECTING_LABEL = 'Protegiendo tus datos…';
export const SECRETS_SAVED_NOTICE =
  'Tu contraseña y tu código ya quedaron guardados. Podés reintentar, o cerrar la app y abrirla con esa contraseña.';

export const UNCONFIRMED_SAVE_NOTICE =
  'Todavía no se sabe si tu contraseña y tu código quedaron guardados. Hasta saberlo no se pueden cambiar.';

export const FORGOT_LABEL = 'Olvidé mi contraseña';
export const RECOVERY_TITLE = 'Recuperá tu acceso';
export const RECOVERY_DESCRIPTION =
  'Escribí el código de recuperación que anotaste. Después vas a crear una contraseña y un código nuevos.';
export const RECOVERY_CODE_LABEL = 'Código de recuperación';
export const INCOMPLETE_CODE_MESSAGE = `El código tiene ${RECOVERY_CODE_LENGTH} letras y números. Revisalo y escribilo completo.`;
export const SAVE_AND_OPEN_LABEL = 'Guardar y abrir';
export const SAVING_LABEL = 'Guardando…';

export interface NewSecretsDraft {
  password: string;
  passwordRepeat: string;
  isCodeNoted: boolean;
  confirmation: string;
}

export const EMPTY_SECRETS: NewSecretsDraft = {
  password: '',
  passwordRepeat: '',
  isCodeNoted: false,
  confirmation: '',
};

export interface PasswordProblem {
  field: 'password' | 'passwordRepeat';
  message: string;
}

export function passwordProblemFrom(
  password: string,
  passwordRepeat: string,
): PasswordProblem | null {
  const result = checkNewPassword(password, passwordRepeat);
  if (result.ok) return null;
  const field = result.errors[0]?.code === 'password-mismatch' ? 'passwordRepeat' : 'password';
  return { field, message: messageFrom(result.errors) };
}

const CODE_SEPARATORS = /[\s-]/gu;
const CODE_GROUP_COUNT = RECOVERY_CODE_LENGTH / RECOVERY_CODE_GROUP_LENGTH;

const groupAt = (code: string, index: number): string =>
  code.slice(index * RECOVERY_CODE_GROUP_LENGTH, (index + 1) * RECOVERY_CODE_GROUP_LENGTH);

const normalizedGroup = (group: string): string | null =>
  normalizeRecoveryCode(group.repeat(CODE_GROUP_COUNT))?.slice(0, RECOVERY_CODE_GROUP_LENGTH) ??
  null;

export interface CodeFeedback {
  isMatch: boolean;
  hint: string | null;
  error: string | null;
}

export function codeFeedbackFrom(typed: string, shownCode: string): CodeFeedback {
  const compact = typed.replace(CODE_SEPARATORS, '');
  if (compact.length < RECOVERY_CODE_LENGTH) {
    const hint = `Llevás ${compact.length} de ${RECOVERY_CODE_LENGTH}.`;
    return { isMatch: false, hint, error: null };
  }
  if (compact.length > RECOVERY_CODE_LENGTH) {
    const error = `Sobran caracteres: el código tiene ${RECOVERY_CODE_LENGTH}.`;
    return { isMatch: false, hint: null, error };
  }
  const expected = shownCode.replace(CODE_SEPARATORS, '');
  const wrongGroups = Array.from({ length: CODE_GROUP_COUNT }, (_, index) => index)
    .filter((index) => normalizedGroup(groupAt(compact, index)) !== groupAt(expected, index))
    .map((index) => index + 1);
  if (wrongGroups.length === 0) return { isMatch: true, hint: 'El código coincide.', error: null };
  const subject =
    wrongGroups.length === 1
      ? `El grupo ${wrongGroups[0]} no coincide`
      : `Los grupos ${wrongGroups.slice(0, -1).join(', ')} y ${wrongGroups.at(-1)} no coinciden`;
  return { isMatch: false, hint: null, error: `${subject}. Revisalo en tu papel.` };
}

export type GateScreen = 'app' | 'unlock' | 'missing-key-file' | 'create';

const SCREENS: Record<SecurityState['status'], GateScreen> = {
  unlocked: 'app',
  fictitious: 'app',
  unlock: 'unlock',
  'missing-key-file': 'missing-key-file',
  create: 'create',
  'protect-existing': 'create',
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

export type KnownStatus = SecurityState['status'] | null;

export async function readStatusFrom(
  request: () => Promise<Result<SecurityState>>,
): Promise<KnownStatus> {
  try {
    const result = await withTimeLimit(request(), STATE_TIME_LIMIT_MS);
    return result.ok ? result.value.status : null;
  } catch {
    return null;
  }
}

export interface SaveLock {
  isLocked: boolean;
  isKeySaved: boolean;
}

export const NOTHING_SAVED: SaveLock = { isLocked: false, isKeySaved: false };

export interface FailedSave {
  flow: 'create' | 'recovery';
  isAnswered: boolean;
  status: KnownStatus;
}

export function saveLockAfter(
  previous: SaveLock,
  { flow, isAnswered, status }: FailedSave,
): SaveLock {
  if (status === null) return { ...previous, isLocked: true };
  const isKeySaved = flow === 'create' && status === 'unlock';
  return { isLocked: isKeySaved || !isAnswered, isKeySaved };
}

export function withTimeLimit<T>(request: Promise<T>, limitMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(UNREACHABLE_MESSAGE)), limitMs);
    request.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
