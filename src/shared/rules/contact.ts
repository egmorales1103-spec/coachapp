import { readOwnField } from '../own-field';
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

const INVISIBLE_BLANK_CHARS = String.raw`\p{White_Space}\p{Cf}\p{Cc}⠀ㅤᅟᅠﾠ᠎`;
const INVISIBLE_BLANK = `[${INVISIBLE_BLANK_CHARS}]`;
const BORDER_BLANKS = new RegExp(`^${INVISIBLE_BLANK}+|${INVISIBLE_BLANK}+$`, 'gu');

export const trimBorderBlanks = (text: string): string => text.replace(BORDER_BLANKS, '');

const NO_VISIBLE_CONTENT = new RegExp(`^[\\p{M}${INVISIBLE_BLANK_CHARS}]*$`, 'u');

export const hasVisibleContent = (text: string): boolean => !NO_VISIBLE_CONTENT.test(text);

export const CONTACT_NAME_INPUT_MAX_LENGTH = 500;

export function validateContactName(input: unknown): Result<string> {
  if (typeof input !== 'string') {
    return fail('name-not-text', 'El nombre debe ser texto.');
  }
  if (input.length > CONTACT_NAME_INPUT_MAX_LENGTH) {
    return fail(
      'name-input-too-long',
      `El nombre no puede tener más de ${CONTACT_NAME_MAX_LENGTH} caracteres.`,
    );
  }
  const trimmed = trimBorderBlanks(input).normalize('NFC');
  if (!hasVisibleContent(trimmed)) {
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

export const CONTACT_ORIGINS = [
  'instagram',
  'facebook',
  'tiktok',
  'whatsapp',
  'referido',
  'gimnasio',
  'otro',
] as const;

export type ContactOrigin = (typeof CONTACT_ORIGINS)[number];

export const LOCAL_PHONE_DIGITS = 8;
export const LOCAL_COUNTRY_CODE = '506';
export const INTERNATIONAL_PHONE_MIN_DIGITS = 8;
export const INTERNATIONAL_PHONE_MAX_DIGITS = 15;
export const PHONE_INPUT_MAX_LENGTH = 50;

const PHONE_SEPARATORS = new RegExp(`${INVISIBLE_BLANK}|[\\p{Pd}().]`, 'gu');
const PHONE_SHAPE = /^(\+?)([0-9]*)$/;
const INTERNATIONAL_DIAL_PREFIX = '00';

const invalidPhoneLength = () =>
  fail(
    'phone-invalid-length',
    `El teléfono debe tener ${LOCAL_PHONE_DIGITS} dígitos, o empezar con + y el código de país (de ${INTERNATIONAL_PHONE_MIN_DIGITS} a ${INTERNATIONAL_PHONE_MAX_DIGITS} dígitos).`,
  );

const toInternational = (digits: string): Result<string> => {
  if (
    digits.startsWith(LOCAL_COUNTRY_CODE) &&
    digits.length !== LOCAL_COUNTRY_CODE.length + LOCAL_PHONE_DIGITS
  ) {
    return fail(
      'phone-invalid-local-length',
      `Los números de Costa Rica (+${LOCAL_COUNTRY_CODE}) tienen ${LOCAL_PHONE_DIGITS} dígitos después del código de país.`,
    );
  }
  if (
    digits.length < INTERNATIONAL_PHONE_MIN_DIGITS ||
    digits.length > INTERNATIONAL_PHONE_MAX_DIGITS
  ) {
    return invalidPhoneLength();
  }
  if (digits.startsWith('0')) {
    return fail('phone-invalid-country-code', 'El código de país no puede empezar con 0.');
  }
  return ok(`+${digits}`);
};

export function normalizePhone(input: unknown): Result<string | null> {
  if (input === null || input === undefined) {
    return ok(null);
  }
  if (typeof input !== 'string') {
    return fail('phone-not-text', 'El teléfono debe ser texto.');
  }
  if (input.length > PHONE_INPUT_MAX_LENGTH) {
    return fail(
      'phone-too-long',
      `El teléfono no puede tener más de ${PHONE_INPUT_MAX_LENGTH} caracteres, contando espacios y guiones.`,
    );
  }
  if (input.replace(BORDER_BLANKS, '').length === 0) {
    return ok(null);
  }
  const shape = PHONE_SHAPE.exec(input.replace(PHONE_SEPARATORS, ''));
  if (shape === null) {
    return fail(
      'phone-invalid-characters',
      'El teléfono solo puede tener números, un + al inicio, espacios, guiones, puntos o paréntesis.',
    );
  }
  const [, plus, digits = ''] = shape;
  if (plus === '+') {
    return toInternational(digits);
  }
  if (digits.length === LOCAL_PHONE_DIGITS) {
    return ok(`+${LOCAL_COUNTRY_CODE}${digits}`);
  }
  if (digits.startsWith(INTERNATIONAL_DIAL_PREFIX)) {
    return toInternational(digits.slice(INTERNATIONAL_DIAL_PREFIX.length));
  }
  return invalidPhoneLength();
}

const isContactOrigin = (value: string): value is ContactOrigin =>
  (CONTACT_ORIGINS as readonly string[]).includes(value);

export function validateOrigin(input: unknown): Result<ContactOrigin | null> {
  if (input === null || input === undefined || input === '') {
    return ok(null);
  }
  if (typeof input !== 'string') {
    return fail('origin-not-text', 'El origen debe ser texto.');
  }
  if (!isContactOrigin(input)) {
    return fail('origin-invalid', 'Elegí un origen de la lista.');
  }
  return ok(input);
}

export interface ContactInput {
  name: string;
  phone: string | null;
  origin: ContactOrigin | null;
}

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

export function validateContactInput(input: unknown): Result<ContactInput> {
  if (!isPlainObject(input)) {
    return fail('contact-not-object', 'Los datos del contacto no tienen el formato esperado.');
  }
  const name = validateContactName(readOwnField(input, 'name'));
  if (!name.ok) {
    return name;
  }
  const phone = normalizePhone(readOwnField(input, 'phone'));
  if (!phone.ok) {
    return phone;
  }
  const origin = validateOrigin(readOwnField(input, 'origin'));
  if (!origin.ok) {
    return origin;
  }
  return ok({ name: name.value, phone: phone.value, origin: origin.value });
}
