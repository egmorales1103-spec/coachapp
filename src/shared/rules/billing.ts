import { fail, ok, type Result } from '../result';
import {
  addDays,
  daysInMonth,
  type IsoDate,
  makeDate,
  nextPeriod,
  type Period,
  periodOf,
} from './date';
import type { Membership } from './membership';
import type { Money } from './money';

export const DAYS_BEFORE_DUE = 7;

export const VOID_REASON_MAX_LENGTH = 200;

export const CLOCK_BEHIND_WARNING =
  'La fecha de la computadora es anterior a la última vez que se abrió la app. No se generaron cobros; revisá el reloj.';

export interface PlannedCharge {
  period: Period;
  dueDate: IsoDate;
  amount: Money;
}

export function dueDateOf(period: Period, dayOfMonth: number): IsoDate {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return makeDate(year, month, Math.min(dayOfMonth, daysInMonth(year, month)));
}

function dueDateFor(membership: Membership, period: Period): IsoDate {
  return period === periodOf(membership.startDate)
    ? membership.startDate
    : dueDateOf(period, membership.dayOfMonth);
}

export interface GenerationResult {
  charges: PlannedCharge[];
  warning: string | null;
}

export function generateCharges(
  membership: Membership,
  existingPeriods: readonly Period[],
  today: IsoDate,
  lastSeenOn: IsoDate | null,
): GenerationResult {
  if (lastSeenOn !== null && today < lastSeenOn) {
    return { charges: [], warning: CLOCK_BEHIND_WARNING };
  }
  const existing = new Set(existingPeriods);
  const charges: PlannedCharge[] = [];
  let period = periodOf(membership.startDate);
  for (;;) {
    const dueDate = dueDateFor(membership, period);
    if (addDays(dueDate, -DAYS_BEFORE_DUE) > today) break;
    if (!existing.has(period)) charges.push({ period, dueDate, amount: membership.price });
    period = nextPeriod(period);
  }
  return { charges, warning: null };
}

export function nextDueDate(
  membership: Membership,
  existingPeriods: readonly Period[],
  today: IsoDate,
): IsoDate {
  const existing = new Set(existingPeriods);
  const startPeriod = periodOf(membership.startDate);
  const todayPeriod = periodOf(today);
  let period = todayPeriod;
  if (startPeriod > todayPeriod) period = startPeriod;
  while (existing.has(period)) period = nextPeriod(period);
  return dueDateFor(membership, period);
}

export function previewChargeCount(membership: Membership, today: IsoDate): number {
  return generateCharges(membership, [], today, null).charges.length;
}

export type ChargeStatus = 'pendiente' | 'vencido' | 'pagado' | 'anulado';

export interface ChargeState {
  dueDate: IsoDate;
  paidOn: IsoDate | null;
  voided: boolean;
}

export function chargeStatus(charge: ChargeState, today: IsoDate): Result<ChargeStatus> {
  if (charge.voided && charge.paidOn) {
    return fail('charge-inconsistent', 'Un cobro no puede estar pagado y anulado a la vez.');
  }
  if (charge.voided) return ok('anulado');
  if (charge.paidOn) return ok('pagado');
  return ok(today > charge.dueDate ? 'vencido' : 'pendiente');
}

export type VoidOperation = 'void-payment' | 'void-charge' | 'undo-void';

const chargeNotPaid = () =>
  fail('charge-not-paid', 'Este cobro no tiene un pago registrado; no hay pago que anular.');

function rejectionFor(operation: VoidOperation, status: ChargeStatus): Result<never> | null {
  if (operation === 'void-payment') return status === 'pagado' ? null : chargeNotPaid();
  if (operation === 'undo-void') {
    return status === 'anulado'
      ? null
      : fail('charge-not-voided', 'Este cobro no está anulado; no hay anulación que deshacer.');
  }
  if (status === 'pagado') {
    return fail('charge-paid', 'Este cobro está pagado. Para anularlo, primero anulá el pago.');
  }
  if (status === 'anulado') return fail('charge-already-voided', 'Este cobro ya está anulado.');
  return null;
}

export function checkVoidOperation(
  operation: VoidOperation,
  charge: ChargeState,
  today: IsoDate,
): Result<ChargeStatus> {
  const status = chargeStatus(charge, today);
  if (!status.ok) return status;
  return rejectionFor(operation, status.value) ?? status;
}
