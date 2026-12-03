import {
  type Contact,
  type ContactOrigin,
  type ContactStage,
  isDuplicatePhoneError,
} from '../../../shared/contact';
import type { ContactDraft } from '../../../shared/ipc';
import type { Result, RuleError } from '../../../shared/result';
import {
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_ORIGINS,
  LOCAL_COUNTRY_CODE,
  LOCAL_PHONE_DIGITS,
} from '../../../shared/rules/contact';
import { dateParts, parseIsoDate } from '../../../shared/rules/date';

export const NAME_HINT = `Hasta ${CONTACT_NAME_MAX_LENGTH} caracteres. Enter también guarda.`;
export const EMPTY_LIST_TITLE = 'Todavía no hay contactos';
export const EMPTY_LIST_DESCRIPTION =
  'Escribí un nombre arriba para empezar. Cada contacto nuevo entra como lead.';
export const LIST_ERROR_TITLE = 'No se pudo cargar la lista de contactos.';
export const SAVE_UNEXPECTED_MESSAGE = 'No se pudo guardar el contacto. Intentá de nuevo.';
export const PHONE_HINT = '8 dígitos para Costa Rica, o + y el código de país.';
export const NO_ORIGIN_LABEL = 'Sin origen';
export const LIST_UNEXPECTED_MESSAGE =
  'Los datos siguen guardados en tu computadora. Probá de nuevo.';

const STAGE_LABELS: Record<ContactStage, string> = {
  lead: 'Lead',
  contactado: 'Contactado',
  negociando: 'Negociando',
  cliente: 'Cliente',
  ex_cliente: 'Ex cliente',
  perdido: 'Perdido',
};

const countFormat = new Intl.NumberFormat('es-CR');

export function stageLabel(stage: ContactStage): string {
  return STAGE_LABELS[stage];
}

export function stageTone(stage: ContactStage): 'emphasis' | 'neutral' {
  return stage === 'cliente' ? 'emphasis' : 'neutral';
}

export function contactCountLabel(count: number): string {
  if (count === 0) return 'Sin contactos';
  if (count === 1) return '1 contacto';
  return `${countFormat.format(count)} contactos`;
}

export function initialOf(name: string): string {
  const [firstCharacter = ''] = name.trim();
  return firstCharacter.toLocaleUpperCase('es-CR');
}

export function failureMessage(result: Result<unknown>, fallback: string): string | null {
  if (result.ok) return null;
  return result.errors[0]?.message ?? fallback;
}

const ORIGIN_LABELS: Record<ContactOrigin, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  whatsapp: 'WhatsApp',
  referido: 'Referido',
  gimnasio: 'Gimnasio',
  otro: 'Otro',
};

export function originLabel(origin: ContactOrigin): string {
  return ORIGIN_LABELS[origin];
}

export const ORIGIN_OPTIONS: readonly { value: ContactOrigin | ''; label: string }[] = [
  { value: '', label: NO_ORIGIN_LABEL },
  ...CONTACT_ORIGINS.map((origin) => ({ value: origin, label: originLabel(origin) })),
];

export function originFromOptionValue(value: string): ContactOrigin | '' {
  return CONTACT_ORIGINS.find((origin) => origin === value) ?? '';
}

const LOCAL_STORED_PHONE = new RegExp(
  String.raw`^\+${LOCAL_COUNTRY_CODE}(\d{${LOCAL_PHONE_DIGITS}})$`,
);

export function formatPhone(phone: string | null): string {
  if (phone === null) return '';
  const local = LOCAL_STORED_PHONE.exec(phone)?.[1];
  if (local === undefined) return phone;
  const half = LOCAL_PHONE_DIGITS / 2;
  return `${local.slice(0, half)} ${local.slice(half)}`;
}

export type ContactFormValues = {
  name: string;
  phone: string;
  origin: ContactOrigin | '';
};

export const EMPTY_CONTACT_FORM: ContactFormValues = { name: '', phone: '', origin: '' };

export function contactDraftFrom(
  values: ContactFormValues,
  confirmDuplicate: boolean,
): ContactDraft {
  const draft: ContactDraft = {
    name: values.name,
    phone: values.phone,
    origin: values.origin === '' ? null : values.origin,
  };
  return confirmDuplicate ? { ...draft, confirmDuplicate: true } : draft;
}

export type ContactField = keyof ContactFormValues;

const CONTACT_FIELDS: readonly ContactField[] = ['name', 'phone', 'origin'];

export function fieldOfErrorCode(code: string): ContactField | null {
  return CONTACT_FIELDS.find((field) => code.startsWith(`${field}-`)) ?? null;
}

export type ContactFormFeedback = {
  fieldErrors: Partial<Record<ContactField, string>>;
  formError: string | null;
  duplicateWarning: string | null;
};

export const NO_FEEDBACK: ContactFormFeedback = {
  fieldErrors: {},
  formError: null,
  duplicateWarning: null,
};

export function feedbackFromErrors(
  errors: readonly RuleError[],
  fallback: string,
): ContactFormFeedback {
  const fieldErrors: Partial<Record<ContactField, string>> = {};
  let formError: string | null = null;
  let duplicateWarning: string | null = null;
  for (const error of errors) {
    const field = fieldOfErrorCode(error.code);
    if (isDuplicatePhoneError(error)) duplicateWarning ??= error.message;
    else if (field) fieldErrors[field] ??= error.message;
    else formError ??= error.message;
  }
  const hasFeedback =
    duplicateWarning !== null || formError !== null || Object.keys(fieldErrors).length > 0;
  return { fieldErrors, formError: hasFeedback ? formError : fallback, duplicateWarning };
}

export function fieldToFocusAfterSave(feedback: ContactFormFeedback): ContactField {
  return CONTACT_FIELDS.find((field) => feedback.fieldErrors[field] !== undefined) ?? 'name';
}

export const NO_PHONE_LABEL = 'Sin teléfono: no se podrán enviar recordatorios por WhatsApp';
export const DETAIL_UNEXPECTED_MESSAGE = 'No se pudo cargar el contacto. Intentá de nuevo.';

export function contactFormValuesFrom(contact: Contact): ContactFormValues {
  return {
    name: contact.name,
    phone: formatPhone(contact.phone),
    origin: contact.origin ?? '',
  };
}

const createdOnFormat = new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatCreatedOn(createdOn: string): string {
  const parsed = parseIsoDate(createdOn);
  if (!parsed.ok) return createdOn;
  const { year, month, day } = dateParts(parsed.value);
  return createdOnFormat.format(Date.UTC(year, month - 1, day));
}

export type DetailLoadFailure = { message: string; canRetry: boolean };

const PERMANENT_DETAIL_ERRORS: readonly string[] = ['contact-not-found', 'contact-id-invalid'];

export function detailLoadFailure(errors: readonly RuleError[]): DetailLoadFailure {
  const [firstError] = errors;
  if (firstError === undefined) return { message: DETAIL_UNEXPECTED_MESSAGE, canRetry: true };
  return {
    message: firstError.message,
    canRetry: !PERMANENT_DETAIL_ERRORS.includes(firstError.code),
  };
}
