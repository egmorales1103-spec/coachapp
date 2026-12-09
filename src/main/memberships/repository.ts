import type { Charge, Membership } from '../../shared/membership';
import type { PlannedCharge } from '../../shared/rules/billing';
import type { Membership as MembershipTerms } from '../../shared/rules/membership';
import { CHARGE_COLUMNS } from '../charges/repository';
import type { AppDatabase } from '../db/open';

const MEMBERSHIP_COLUMNS =
  'id, contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on, closed_on';

const prefixed = (alias: string, columns: string) =>
  columns
    .split(', ')
    .map((column) => `${alias}.${column}`)
    .join(', ');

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

export function hasActiveMembershipForPlan(
  db: AppDatabase,
  contactId: number,
  planId: number,
): boolean {
  return (
    db
      .prepare<[number, number], number>(
        'SELECT 1 FROM memberships WHERE contact_id = ? AND plan_id = ? AND closed_on IS NULL LIMIT 1',
      )
      .pluck()
      .get(contactId, planId) !== undefined
  );
}

export type MembershipWithPlanName = Membership & { plan_name: string };

export function listMembershipsOfContact(
  db: AppDatabase,
  contactId: number,
): MembershipWithPlanName[] {
  return db
    .prepare<[number], MembershipWithPlanName>(
      `SELECT ${prefixed('m', MEMBERSHIP_COLUMNS)}, p.name AS plan_name FROM memberships m JOIN plans p ON p.id = m.plan_id WHERE m.contact_id = ? ORDER BY m.start_on DESC, m.id DESC`,
    )
    .all(contactId);
}

export function listChargesOfContact(db: AppDatabase, contactId: number): Charge[] {
  return db
    .prepare<[number], Charge>(
      `SELECT ${prefixed('c', CHARGE_COLUMNS)} FROM charges c JOIN memberships m ON m.id = c.membership_id WHERE m.contact_id = ? ORDER BY c.period DESC, c.id DESC`,
    )
    .all(contactId);
}

export function findMembershipById(db: AppDatabase, membershipId: number): Membership | undefined {
  return db
    .prepare<[number], Membership>(`SELECT ${MEMBERSHIP_COLUMNS} FROM memberships WHERE id = ?`)
    .get(membershipId);
}

export function closeMembership(db: AppDatabase, membershipId: number, closedOn: string): number {
  return db
    .prepare<[string, number]>(
      'UPDATE memberships SET closed_on = ? WHERE id = ? AND closed_on IS NULL',
    )
    .run(closedOn, membershipId).changes;
}

export function updateMembershipDay(
  db: AppDatabase,
  membershipId: number,
  dayOfMonth: number,
): number {
  return db
    .prepare<[number, number]>(
      'UPDATE memberships SET day_of_month = ? WHERE id = ? AND closed_on IS NULL',
    )
    .run(dayOfMonth, membershipId).changes;
}

export function listChargesOfMembership(db: AppDatabase, membershipId: number): Charge[] {
  return db
    .prepare<[number], Charge>(
      `SELECT ${CHARGE_COLUMNS} FROM charges WHERE membership_id = ? ORDER BY period, id`,
    )
    .all(membershipId);
}

export function countActiveMembershipsOfContact(
  db: AppDatabase,
  contactId: number,
  ignoredMembershipId: number | null,
): number {
  return db
    .prepare<[number, number], number>(
      'SELECT COUNT(*) FROM memberships WHERE contact_id = ? AND closed_on IS NULL AND id <> ?',
    )
    .pluck()
    .get(contactId, ignoredMembershipId ?? 0) as number;
}
