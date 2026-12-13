import { fail, ok, type Result } from '../result';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_INPUT_MAX_LENGTH = PASSWORD_MAX_LENGTH * 4;

export const RECOVERY_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_CODE_LENGTH = 20;
export const RECOVERY_CODE_GROUP_LENGTH = 4;

const CONTROL_OR_INVISIBLE = /[\p{Cc}\p{Cf}]/u;
const JOINER_BETWEEN_EMOJI = /(?<=\p{Extended_Pictographic}️?)‍(?=\p{Extended_Pictographic})/gu;
const LONE_SURROGATE = /\p{Cs}/u;
const ONLY_WHITESPACE = /^\s*$/u;
const CODE_SEPARATORS = /[\s-]/gu;
const CONFUSABLE_CHARACTERS: Readonly<Record<string, string>> = { O: '0', I: '1', L: '1' };

export const normalizePassword = (password: string): string => password.normalize('NFC');

const passwordTooLong = () =>
  fail(
    'password-too-long',
    `La contraseña no puede tener más de ${PASSWORD_MAX_LENGTH} caracteres.`,
  );

export function checkNewPassword(password: unknown, repeat: unknown): Result<string> {
  if (typeof password !== 'string' || typeof repeat !== 'string') {
    return fail('password-invalid', 'La contraseña debe ser texto.');
  }
  if (password.length > PASSWORD_INPUT_MAX_LENGTH) return passwordTooLong();
  const normalized = normalizePassword(password);
  if (LONE_SURROGATE.test(normalized)) {
    return fail('password-invalid', 'La contraseña tiene un carácter que no se puede usar.');
  }
  if (CONTROL_OR_INVISIBLE.test(normalized.replace(JOINER_BETWEEN_EMOJI, ''))) {
    return fail(
      'password-invisible-character',
      'La contraseña tiene un carácter de control o invisible que no se puede usar.',
    );
  }
  if (ONLY_WHITESPACE.test(normalized)) {
    return fail('password-blank', 'La contraseña no puede estar en blanco.');
  }
  const length = [...normalized].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return fail(
      'password-too-short',
      `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`,
    );
  }
  if (length > PASSWORD_MAX_LENGTH) return passwordTooLong();
  if (normalizePassword(repeat) !== normalized) {
    return fail('password-mismatch', 'Las dos contraseñas no coinciden.');
  }
  return ok(normalized);
}

export function normalizeRecoveryCode(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > RECOVERY_CODE_LENGTH * 4) return null;
  const cleaned = text
    .toUpperCase()
    .replace(CODE_SEPARATORS, '')
    .replace(/[OIL]/gu, (character) => CONFUSABLE_CHARACTERS[character] ?? character);
  if (cleaned.length !== RECOVERY_CODE_LENGTH) return null;
  for (const character of cleaned) {
    if (!RECOVERY_CODE_ALPHABET.includes(character)) return null;
  }
  return cleaned;
}

export function formatRecoveryCode(code: string): string {
  const groups: string[] = [];
  for (let start = 0; start < code.length; start += RECOVERY_CODE_GROUP_LENGTH) {
    groups.push(code.slice(start, start + RECOVERY_CODE_GROUP_LENGTH));
  }
  return groups.join('-');
}
