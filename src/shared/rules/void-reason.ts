import { fail, ok, type Result } from '../result';
import { VOID_REASON_MAX_LENGTH } from './billing';
import { trimBorderBlanks } from './contact';

declare const voidReasonBrand: unique symbol;

export type VoidReason = string & { readonly [voidReasonBrand]: true };

const NULL_CHARACTER = String.fromCharCode(0);

const MAX_UTF16_UNITS_PER_CHARACTER = 2;

const reasonRequired = () => fail('reason-required', 'Escribí el motivo.');

const reasonTooLong = () =>
  fail('reason-too-long', `El motivo no puede tener más de ${VOID_REASON_MAX_LENGTH} caracteres.`);

const exceedsMaxLength = (reason: string): boolean =>
  reason.length > VOID_REASON_MAX_LENGTH * MAX_UTF16_UNITS_PER_CHARACTER ||
  [...reason].length > VOID_REASON_MAX_LENGTH;

export function validateVoidReason(input: unknown): Result<VoidReason> {
  if (input === undefined || input === null) return reasonRequired();
  if (typeof input !== 'string') return fail('reason-invalid', 'El motivo debe ser texto.');
  const reason = trimBorderBlanks(input);
  if (reason === '') return reasonRequired();
  if (reason.includes(NULL_CHARACTER)) {
    return fail('reason-invalid', 'El motivo tiene un carácter que no se puede guardar.');
  }
  if (exceedsMaxLength(reason)) return reasonTooLong();
  return ok(reason as VoidReason);
}
