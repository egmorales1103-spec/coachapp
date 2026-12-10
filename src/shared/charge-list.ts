import type { ContactCharge } from './membership';
import { fail, ok, type Result } from './result';
import type { IsoDate } from './rules/date';
import type { Currency } from './rules/money';

export const CHARGE_FILTERS = ['por-cobrar', 'vencido', 'pagado', 'anulado', 'todos'] as const;

export type ChargeFilter = (typeof CHARGE_FILTERS)[number];

export interface ListedCharge extends ContactCharge {
  contact_id: number;
  contact_name: string;
  plan_name: string;
  membership_closed_on: string | null;
}

export type ReminderBlock = 'phone-missing' | 'phone-invalid' | 'charge-not-remindable';

export interface ChargeListRow extends ListedCharge {
  reminder_blocked_by: ReminderBlock | null;
}

export interface ChargeList {
  today: IsoDate;
  charges: ChargeListRow[];
  count: number;
  totalCents: number;
  currency: Currency;
}

export function parseChargeFilter(value: unknown): Result<ChargeFilter> {
  if (value === undefined || value === null) {
    return fail('filter-missing', 'Falta elegir qué cobros mostrar.');
  }
  const filter = CHARGE_FILTERS.find((candidate) => candidate === value);
  return filter === undefined
    ? fail('filter-invalid', 'El filtro de cobros no es válido.')
    : ok(filter);
}
