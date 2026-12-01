import { fail, ok, type Result } from '../result';

export const CONTACT_NAME_MAX_LENGTH = 100;

export const CONTACT_STAGES = [
  'lead',
  'contactado',
  'negociando',
  'cliente',
  'ex_cliente',
  'perdido',
] as const;

export type ContactStage = (typeof CONTACT_STAGES)[number];

const INVISIBLE_BLANK = String.raw`[\p{White_Space}\p{Cf}\p{Cc}⠀ㅤᅟᅠﾠ᠎]`;
const BORDER_BLANKS = new RegExp(`^${INVISIBLE_BLANK}+|${INVISIBLE_BLANK}+$`, 'gu');

export function validateContactName(input: unknown): Result<string> {
  if (typeof input !== 'string') {
    return fail('name-not-text', 'El nombre debe ser texto.');
  }
  const trimmed = input.replace(BORDER_BLANKS, '');
  if (trimmed.length === 0) {
    return fail('name-empty', 'Escribí el nombre del contacto.');
  }
  if ([...trimmed].length > CONTACT_NAME_MAX_LENGTH) {
    return fail(
      'name-too-long',
      `El nombre no puede tener más de ${CONTACT_NAME_MAX_LENGTH} caracteres.`,
    );
  }
  if (/\p{Cc}/u.test(trimmed)) {
    return fail(
      'name-invalid-characters',
      'El nombre tiene caracteres de control que no se permiten.',
    );
  }
  return ok(trimmed);
}
