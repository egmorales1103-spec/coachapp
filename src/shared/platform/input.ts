import { readOwnField } from '../own-field';
import { fail, ok, type Result, type RuleError } from '../result';
import { hasVisibleContent, trimBorderBlanks } from '../rules/contact';
import { type IsoDate, parseIsoDate } from '../rules/date';

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANT_FORMAT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const FORBIDDEN_CONTROLS = /[^\P{Cc}\n]|[\u202A-\u202E\u2066-\u2069]|\p{Cs}/u;

export interface TextRule {
  label: string;
  max: number;
  required?: boolean;
  multiline?: boolean;
}

export interface NumberRule {
  label: string;
  min: number;
  max: number;
}

export class InputError extends Error {
  override readonly name = 'InputError';

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function readRecord(input: unknown, label: string): object {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InputError('not-object', `${label}: el formato no es válido.`);
  }
  return input;
}

export const field = (input: object, name: string): unknown => readOwnField(input, name);

export function readText(input: unknown, { label, max, required, multiline }: TextRule): string {
  if (input === undefined || input === null) {
    if (required) throw new InputError('text-empty', `${label}: escribí un texto.`);
    return '';
  }
  if (typeof input !== 'string') {
    throw new InputError('text-invalid', `${label}: debe ser texto.`);
  }
  if (input.length > max * 4) {
    throw new InputError('text-too-long', `${label}: usá ${max} caracteres o menos.`);
  }
  const text = trimBorderBlanks(input.replace(/\r\n?/g, '\n')).normalize('NFC');
  if (!hasVisibleContent(text)) {
    if (required) throw new InputError('text-empty', `${label}: escribí un texto.`);
    return '';
  }
  if ([...text].length > max) {
    throw new InputError('text-too-long', `${label}: usá ${max} caracteres o menos.`);
  }
  if (FORBIDDEN_CONTROLS.test(text) || (!multiline && text.includes('\n'))) {
    throw new InputError('text-invalid', `${label}: tiene caracteres que no se permiten.`);
  }
  return text;
}

export function readInteger(input: unknown, { label, min, max }: NumberRule): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) {
    throw new InputError('number-invalid', `${label}: usá un número entero entre ${min} y ${max}.`);
  }
  return input;
}

export function readList(input: unknown, label: string, max: number): readonly unknown[] {
  if (!Array.isArray(input)) {
    throw new InputError('list-invalid', `${label}: el formato no es válido.`);
  }
  if (input.length > max) {
    throw new InputError('list-too-long', `${label}: el máximo es ${max}.`);
  }
  return Array.from(input);
}

export function readUuid(input: unknown, label: string): string {
  if (typeof input !== 'string' || !UUID_FORMAT.test(input)) {
    throw new InputError('id-invalid', `${label}: el identificador no es válido.`);
  }
  return input;
}

export function readInstant(input: unknown, label: string): string {
  if (
    typeof input !== 'string' ||
    !INSTANT_FORMAT.test(input) ||
    Number.isNaN(Date.parse(input)) ||
    new Date(input).toISOString() !== input
  ) {
    throw new InputError('instant-invalid', `${label}: la fecha y hora no son válidas.`);
  }
  return input;
}

export function readDate(input: unknown, label: string): IsoDate {
  const date = parseIsoDate(input);
  if (!date.ok) throw new InputError('date-invalid', `${label}: la fecha no es válida.`);
  return date.value;
}

export function readBoolean(input: unknown, label: string): boolean {
  if (typeof input !== 'boolean') {
    throw new InputError('boolean-invalid', `${label}: el valor no es válido.`);
  }
  return input;
}

export function assertUnique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) {
    throw new InputError('id-repeated', `${label}: hay identificadores repetidos.`);
  }
}

export function toResult<T>(read: () => T): Result<T> {
  try {
    return ok(read());
  } catch (error) {
    if (error instanceof InputError) return fail(error.code, error.message);
    throw error;
  }
}

export const errorCodes = (errors: readonly RuleError[]): string =>
  errors.map(({ code }) => code).join(', ');
