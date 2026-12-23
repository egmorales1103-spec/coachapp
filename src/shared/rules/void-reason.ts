import { fail, ok, type Result } from '../result';
import { VOID_REASON_MAX_LENGTH } from './billing';
import { hasVisibleContent, trimBorderBlanks } from './contact';

declare const voidReasonBrand: unique symbol;

export type VoidReason = string & { readonly [voidReasonBrand]: true };

const NULL_CHARACTER = String.fromCharCode(0);

const LONE_SURROGATE = /\p{Cs}/u;

export const VOID_REASON_INPUT_MAX_LENGTH = VOID_REASON_MAX_LENGTH * 4;

const reasonRequired = () => fail('reason-required', 'Escribí el motivo.');

const reasonTooLong = () =>
  fail('reason-too-long', `El motivo no puede tener más de ${VOID_REASON_MAX_LENGTH} caracteres.`);

export function validateVoidReason(input: unknown): Result<VoidReason> {
  if (input === undefined || input === null) return reasonRequired();
  if (typeof input !== 'string') return fail('reason-invalid', 'El motivo debe ser texto.');
  if (input.length > VOID_REASON_INPUT_MAX_LENGTH) return reasonTooLong();
  const reason = trimBorderBlanks(input);
  if (!hasVisibleContent(reason)) return reasonRequired();
  if (reason.includes(NULL_CHARACTER) || LONE_SURROGATE.test(reason)) {
    return fail('reason-invalid', 'El motivo tiene un carácter que no se puede guardar.');
  }
  if ([...reason].length > VOID_REASON_MAX_LENGTH) return reasonTooLong();
  return ok(reason as VoidReason);
}
