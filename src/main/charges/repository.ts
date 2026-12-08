import type { Charge } from '../../shared/membership';
import type { ChargeState } from '../../shared/rules/billing';
import type { IsoDate } from '../../shared/rules/date';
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
