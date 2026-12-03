import type { PendingFollowUp } from '../../../shared/follow-up';
import type { RuleError } from '../../../shared/result';
import { formatFollowUpDate } from '../contacts/follow-up-view';

export const NEXT_FOLLOW_UP_COLUMN_TITLE = 'Próximo seguimiento';
export const TODAY_LABEL = 'Hoy';
export const NO_FOLLOW_UP_LABEL = '—';
export const FOLLOW_UP_NOT_LOADED_LABEL = 'No se pudo cargar';
export const FOLLOW_UPS_ERROR_TITLE = 'No se pudieron cargar los seguimientos.';
export const FOLLOW_UPS_UNEXPECTED_MESSAGE =
  'Las etapas se ven igual. Probá de nuevo para ver los próximos seguimientos.';

export function nextFollowUpLabel(followUp: PendingFollowUp | null, today: string): string {
  if (followUp === null) return NO_FOLLOW_UP_LABEL;
  if (followUp.due_on !== null && followUp.due_on === today) return TODAY_LABEL;
  return formatFollowUpDate(followUp.due_on);
}

export function loadFailureMessage(errors: readonly RuleError[], fallback: string): string {
  return errors[0]?.message ?? fallback;
}

export function pendingByContact(
  items: readonly PendingFollowUp[],
): ReadonlyMap<number, PendingFollowUp> {
  return new Map(items.map((followUp) => [followUp.contact_id, followUp]));
}
