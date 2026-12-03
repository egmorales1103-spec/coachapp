import type { PendingFollowUp } from '../../../shared/follow-up';
import type { FollowUpDraft } from '../../../shared/ipc';
import type { RuleError } from '../../../shared/result';
import { FOLLOW_UP_NOTE_MAX_LENGTH } from '../../../shared/rules/follow-up';
import { formatCreatedOn } from './contacts-view';

export const FOLLOW_UP_SECTION_TITLE = 'Próximo seguimiento';
export const NO_PENDING_FOLLOW_UP_LABEL = 'Sin seguimiento pendiente';
export const NO_DUE_DATE_LABEL = 'Sin fecha';
export const OVERDUE_LABEL = 'atrasado';
export const COMPLETE_PROMPT = '¿Fijar el próximo?';
export const DONE_LIST_TITLE = 'Hechos';
export const HEALTH_DATA_NOTICE = 'Ojo: los datos de salud tienen protección especial por ley.';
export const INCOMPLETE_DUE_ON_MESSAGE = 'Completá la fecha o dejala vacía.';
export const NOTE_MAX_LENGTH = FOLLOW_UP_NOTE_MAX_LENGTH;
export const FOLLOW_UP_SAVING_LABEL = 'Guardando…';
export const FOLLOW_UP_SAVE_UNEXPECTED_MESSAGE =
  'No se pudo guardar el seguimiento. Intentá de nuevo.';
export const FOLLOW_UP_LOAD_UNEXPECTED_MESSAGE =
  'No se pudieron cargar los seguimientos. Intentá de nuevo.';

export function formatFollowUpDate(date: string | null): string {
  return date === null ? NO_DUE_DATE_LABEL : formatCreatedOn(date);
}

export type FollowUpFormValues = { dueOn: string; note: string };

export const EMPTY_FOLLOW_UP_FORM: FollowUpFormValues = { dueOn: '', note: '' };

export function followUpFormValuesFrom(pending: PendingFollowUp): FollowUpFormValues {
  return { dueOn: pending.due_on ?? '', note: pending.note };
}

export function followUpDraftFrom(values: FollowUpFormValues): FollowUpDraft {
  return { dueOn: values.dueOn === '' ? null : values.dueOn, note: values.note };
}

export function incompleteDueOnError(dueOn: {
  value: string;
  isIncomplete: boolean;
}): string | null {
  return dueOn.isIncomplete && dueOn.value === '' ? INCOMPLETE_DUE_ON_MESSAGE : null;
}

export type FollowUpField = keyof FollowUpFormValues;

export function followUpFieldOfErrorCode(code: string): FollowUpField | null {
  if (code.startsWith('follow-up-date-')) return 'dueOn';
  if (code.startsWith('follow-up-note-')) return 'note';
  return null;
}

export type FollowUpFeedback = {
  fieldErrors: Partial<Record<FollowUpField, string>>;
  formError: string | null;
  pendingChanged: boolean;
};

export const NO_FOLLOW_UP_FEEDBACK: FollowUpFeedback = {
  fieldErrors: {},
  formError: null,
  pendingChanged: false,
};

const ERRORS_THAT_INVALIDATE_PENDING: readonly string[] = ['follow-up-no-pending'];

export function followUpFeedbackFromErrors(errors: readonly RuleError[]): FollowUpFeedback {
  const fieldErrors: Partial<Record<FollowUpField, string>> = {};
  let formError: string | null = null;
  for (const error of errors) {
    const field = followUpFieldOfErrorCode(error.code);
    if (field) fieldErrors[field] ??= error.message;
    else formError ??= error.message;
  }
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  return {
    fieldErrors,
    formError: hasFieldErrors ? formError : (formError ?? FOLLOW_UP_SAVE_UNEXPECTED_MESSAGE),
    pendingChanged: errors.some((error) => ERRORS_THAT_INVALIDATE_PENDING.includes(error.code)),
  };
}

export function followUpLoadFailureMessage(errors: readonly RuleError[]): string {
  return errors[0]?.message ?? FOLLOW_UP_LOAD_UNEXPECTED_MESSAGE;
}
