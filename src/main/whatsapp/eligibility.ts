import type { ReminderBlock } from '../../shared/charge-list';
import type { ChargeStatus } from '../../shared/rules/billing';
import { normalizePhone } from '../../shared/rules/contact';

export function reminderBlockOf(status: ChargeStatus, phone: string | null): ReminderBlock | null {
  if (status === 'pagado' || status === 'anulado') return 'charge-not-remindable';
  const normalized = normalizePhone(phone);
  if (!normalized.ok) return 'phone-invalid';
  return normalized.value === null ? 'phone-missing' : null;
}
