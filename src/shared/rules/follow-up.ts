import { readOwnField } from '../own-field';
import { fail, ok, type Result } from '../result';
import { CONTACT_STAGES, type ContactStage, hasVisibleContent, trimBorderBlanks } from './contact';
import { type IsoDate, isBefore, parseIsoDate } from './date';

export const FOLLOW_UP_NOTE_MAX_LENGTH = 200;
export const FOLLOW_UP_NOTE_INPUT_MAX_LENGTH = 2000;

export interface FollowUpInput {
  dueOn: IsoDate | null;
  note: string;
}

export interface FollowUpDates {
  due_on: IsoDate | null;
  done_on: IsoDate | null;
}

const noteTooLong = () =>
  fail(
    'follow-up-note-too-long',
    `La nota del seguimiento no puede tener más de ${FOLLOW_UP_NOTE_MAX_LENGTH} caracteres.`,
  );

export function validateFollowUpNote(input: unknown): Result<string> {
  if (typeof input !== 'string') {
    return fail('follow-up-note-not-text', 'La nota del seguimiento debe ser texto.');
  }
  if (input.length > FOLLOW_UP_NOTE_INPUT_MAX_LENGTH) {
    return noteTooLong();
  }
  const trimmed = trimBorderBlanks(input);
  if (!hasVisibleContent(trimmed)) {
    return fail('follow-up-note-empty', 'Escribí una nota corta para el seguimiento.');
  }
  if ([...trimmed].length > FOLLOW_UP_NOTE_MAX_LENGTH) {
    return noteTooLong();
  }
  if (/\p{Cc}/u.test(trimmed)) {
    return fail(
      'follow-up-note-invalid-characters',
      'La nota tiene caracteres de control que no se permiten.',
    );
  }
  return ok(trimmed);
}

export function validateFollowUpDueDate(input: unknown): Result<IsoDate | null> {
  if (input === null || input === undefined || input === '') {
    return ok(null);
  }
  const date = parseIsoDate(input);
  if (!date.ok) {
    const [firstError] = date.errors;
    if (firstError?.code === 'date-out-of-range') {
      return fail('follow-up-date-out-of-range', firstError.message);
    }
    return fail(
      'follow-up-date-invalid',
      'La fecha del seguimiento no es válida. Usá el formato AAAA-MM-DD con un día que exista.',
    );
  }
  return date;
}

const isPlainObject = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

const STAGES_THAT_CAN_BE_OVERDUE: readonly string[] = CONTACT_STAGES.filter(
  (stage) => stage !== 'perdido',
);

export function validateFollowUpInput(input: unknown): Result<FollowUpInput> {
  if (!isPlainObject(input)) {
    return fail('follow-up-not-object', 'Los datos del seguimiento no tienen el formato esperado.');
  }
  const dueOn = validateFollowUpDueDate(readOwnField(input, 'dueOn'));
  if (!dueOn.ok) {
    return dueOn;
  }
  const note = validateFollowUpNote(readOwnField(input, 'note'));
  if (!note.ok) {
    return note;
  }
  return ok({ dueOn: dueOn.value, note: note.value });
}

export function isFollowUpOverdue(
  followUp: FollowUpDates,
  stage: ContactStage,
  today: IsoDate,
): boolean {
  if (
    followUp.due_on === null ||
    followUp.done_on !== null ||
    !STAGES_THAT_CAN_BE_OVERDUE.includes(stage)
  ) {
    return false;
  }
  return isBefore(followUp.due_on, today);
}
