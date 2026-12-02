import type { Result, RuleError } from './result';
import type { ContactOrigin, ContactStage } from './rules/contact';

export type { ContactOrigin, ContactStage };

export interface Contact {
  id: number;
  name: string;
  stage: ContactStage;
  created_on: string;
  phone: string | null;
  origin: ContactOrigin | null;
}

export const DUPLICATE_PHONE_CODE = 'duplicate-phone';

export interface DuplicatePhoneError extends RuleError {
  code: typeof DUPLICATE_PHONE_CODE;
  existingContactId: number;
}

export const duplicatePhone = (existingContactId: number): Result<never> => {
  const error: DuplicatePhoneError = {
    code: DUPLICATE_PHONE_CODE,
    message: 'Ya hay otro contacto con este teléfono. Confirmá si querés guardarlo igual.',
    existingContactId,
  };
  return { ok: false, errors: [error] };
};

export const isDuplicatePhoneError = (error: RuleError): error is DuplicatePhoneError =>
  error.code === DUPLICATE_PHONE_CODE &&
  Number.isSafeInteger(Reflect.get(error, 'existingContactId'));
