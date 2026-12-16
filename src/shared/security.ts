export type StartupStatus = 'create' | 'protect-existing' | 'unlock' | 'missing-key-file';

export interface StartupState {
  status: StartupStatus;
  encryptionPending: boolean;
}

export interface SecurityState {
  status: StartupStatus | 'unlocked' | 'fictitious';
  waitSeconds: number;
}

const FIXED_MESSAGES = {
  'recovery-code-mismatch':
    'El código que escribiste no es igual al que se mostró. Revisalo y volvé a escribirlo completo.',
  'creation-not-started': 'Primero hay que generar el código de recuperación.',
  'recovery-not-started': 'Primero hay que escribir el código de recuperación actual.',
  'too-many-attempts': 'Hubo demasiados intentos seguidos. Esperá antes de volver a probar.',
  'encryption-not-enough-space':
    'No hay espacio libre suficiente en el disco para proteger tus datos. Liberá espacio e intentá de nuevo. No se cambió nada.',
  'encryption-failed':
    'No se pudo terminar de proteger tus datos. Tus datos de antes siguen intactos; se reintenta en la próxima apertura.',
  'already-unlocked': 'La app ya está desbloqueada.',
  'wrong-state': 'Esa acción no corresponde en este momento.',
  'invalid-input': 'Los datos enviados no tienen el formato esperado.',
  'key-file-not-chosen':
    'No se eligió ningún archivo de clave, o el elegido ya no está. Volvé a buscarlo.',
} as const;

export type FixedMessageCode = keyof typeof FIXED_MESSAGES;

export type SecurityErrorCode =
  | FixedMessageCode
  | 'password-invalid'
  | 'password-invisible-character'
  | 'password-too-short'
  | 'password-too-long'
  | 'password-blank'
  | 'password-mismatch'
  | 'wrong-password'
  | 'wrong-recovery-code'
  | 'key-file-unreadable'
  | 'key-file-damaged'
  | 'key-file-unsupported-version'
  | 'key-derivation-failed'
  | 'key-file-write-failed';

export class SecurityError extends Error {
  constructor(
    readonly code: SecurityErrorCode,
    message: string,
    readonly waitSeconds = 0,
  ) {
    super(message);
    this.name = 'SecurityError';
  }
}

export function fixedSecurityError(code: FixedMessageCode, waitSeconds = 0): SecurityError {
  const message =
    code === 'too-many-attempts'
      ? `${FIXED_MESSAGES[code]} Faltan ${waitSeconds} segundos.`
      : FIXED_MESSAGES[code];
  return new SecurityError(code, message, waitSeconds);
}
