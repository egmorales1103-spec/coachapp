import type { Charge, Membership } from '../../shared/membership';
import type { PlannedCharge } from '../../shared/rules/billing';
import type { Membership as MembershipTerms } from '../../shared/rules/membership';
import type { AppDatabase } from '../db/open';

const MEMBERSHIP_COLUMNS =
  'id, contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on';

const CHARGE_COLUMNS = 'id, membership_id, period, due_on, amount_cents, currency, created_on';

export function insertMembership(
  db: AppDatabase,
  contactId: number,
  planId: number,
  terms: MembershipTerms,
  createdOn: string,
): Membership {
  return db
    .prepare<[number, number, string, number, number, string, string], Membership>(
      `INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${MEMBERSHIP_COLUMNS}`,
    )
    .get(
      contactId,
      planId,
      terms.startDate,
      terms.dayOfMonth,
      terms.price.amountCents,
      terms.price.currency,
      createdOn,
    ) as Membership;
}

export function insertCharge(
  db: AppDatabase,
  membershipId: number,
  charge: PlannedCharge,
  createdOn: string,
): Charge {
  return db
    .prepare<[number, string, string, number, string, string], Charge>(
      `INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on) VALUES (?, ?, ?, ?, ?, ?) RETURNING ${CHARGE_COLUMNS}`,
    )
    .get(
      membershipId,
      charge.period,
      charge.dueDate,
      charge.amount.amountCents,
      charge.amount.currency,
      createdOn,
    ) as Charge;
}

export function hasMembershipForPlan(db: AppDatabase, contactId: number, planId: number): boolean {
  return (
    db
      .prepare<[number, number], number>(
        'SELECT 1 FROM memberships WHERE contact_id = ? AND plan_id = ? LIMIT 1',
      )
      .pluck()
      .get(contactId, planId) !== undefined
  );
}
