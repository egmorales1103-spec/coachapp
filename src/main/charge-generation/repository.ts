import type { AppDatabase } from '../db/open';

export interface ActiveMembershipRow {
  id: number;
  start_on: unknown;
  day_of_month: unknown;
  price_cents: unknown;
  currency: unknown;
}

export interface ChargedPeriodRow {
  membership_id: number;
  period: string;
}

export function readLastSeenOn(db: AppDatabase): unknown {
  const row = db
    .prepare<[], { last_seen_on: unknown }>('SELECT last_seen_on FROM app_state WHERE id = 1')
    .get();
  if (row === undefined) throw new Error('falta la fila de app_state');
  return row.last_seen_on;
}

export function writeLastSeenOn(db: AppDatabase, today: string): void {
  const { changes } = db
    .prepare<[string]>('UPDATE app_state SET last_seen_on = ? WHERE id = 1')
    .run(today);
  if (changes !== 1) throw new Error('no se pudo actualizar app_state');
}

export function listActiveMemberships(db: AppDatabase): ActiveMembershipRow[] {
  return db
    .prepare<[], ActiveMembershipRow>(
      'SELECT id, start_on, day_of_month, price_cents, currency FROM memberships WHERE closed_on IS NULL ORDER BY id',
    )
    .all();
}

export function listChargedPeriodsOfActiveMemberships(db: AppDatabase): ChargedPeriodRow[] {
  return db
    .prepare<[], ChargedPeriodRow>(
      'SELECT c.membership_id, c.period FROM charges c JOIN memberships m ON m.id = c.membership_id WHERE m.closed_on IS NULL',
    )
    .all();
}

export interface MembershipNamesRow {
  contact_name: string;
  plan_name: string;
}

export function findMembershipNames(
  db: AppDatabase,
  membershipId: number,
): MembershipNamesRow | undefined {
  return db
    .prepare<[number], MembershipNamesRow>(
      'SELECT c.name AS contact_name, p.name AS plan_name FROM memberships m JOIN contacts c ON c.id = m.contact_id JOIN plans p ON p.id = m.plan_id WHERE m.id = ?',
    )
    .get(membershipId);
}
