import type { Charge } from '../../shared/membership';
import type { ChargeState } from '../../shared/rules/billing';
import type { IsoDate } from '../../shared/rules/date';
import type { VoidReason } from '../../shared/rules/void-reason';
import type { AppDatabase } from '../db/open';

export const CHARGE_COLUMNS =
  'id, membership_id, period, due_on, amount_cents, currency, created_on, paid_on, voided_on';

export const chargeStateOf = (charge: Charge): ChargeState => ({
  dueDate: charge.due_on as IsoDate,
  paidOn: charge.paid_on as IsoDate | null,
  voided: charge.voided_on !== null,
});

export function findChargeById(db: AppDatabase, chargeId: number): Charge | undefined {
  return db
    .prepare<[number], Charge>(`SELECT ${CHARGE_COLUMNS} FROM charges WHERE id = ?`)
    .get(chargeId);
}

export function markChargePaid(db: AppDatabase, chargeId: number, paidOn: IsoDate): number {
  return db
    .prepare<[IsoDate, number]>(
      'UPDATE charges SET paid_on = ? WHERE id = ? AND paid_on IS NULL AND voided_on IS NULL',
    )
    .run(paidOn, chargeId).changes;
}

export function insertPaymentEvent(
  db: AppDatabase,
  chargeId: number,
  occurredOn: IsoDate,
  createdOn: IsoDate,
): void {
  db.prepare<[number, IsoDate, IsoDate]>(
    "INSERT INTO charge_events (charge_id, kind, occurred_on, reason, created_on) VALUES (?, 'payment', ?, NULL, ?)",
  ).run(chargeId, occurredOn, createdOn);
}

export type ReasonedEventKind = 'payment_voided' | 'charge_voided' | 'charge_void_undone';

export function clearChargePayment(db: AppDatabase, chargeId: number): number {
  return db
    .prepare<[number]>(
      'UPDATE charges SET paid_on = NULL WHERE id = ? AND paid_on IS NOT NULL AND voided_on IS NULL',
    )
    .run(chargeId).changes;
}

export function markChargeVoided(db: AppDatabase, chargeId: number, voidedOn: IsoDate): number {
  return db
    .prepare<[IsoDate, number]>(
      'UPDATE charges SET voided_on = ? WHERE id = ? AND paid_on IS NULL AND voided_on IS NULL',
    )
    .run(voidedOn, chargeId).changes;
}

export function clearChargeVoid(db: AppDatabase, chargeId: number): number {
  return db
    .prepare<[number]>(
      'UPDATE charges SET voided_on = NULL WHERE id = ? AND voided_on IS NOT NULL AND paid_on IS NULL',
    )
    .run(chargeId).changes;
}

export function insertReasonedEvent(
  db: AppDatabase,
  chargeId: number,
  kind: ReasonedEventKind,
  reason: VoidReason,
  today: IsoDate,
): void {
  db.prepare<[number, ReasonedEventKind, IsoDate, VoidReason, IsoDate]>(
    'INSERT INTO charge_events (charge_id, kind, occurred_on, reason, created_on) VALUES (?, ?, ?, ?, ?)',
  ).run(chargeId, kind, today, reason, today);
}
