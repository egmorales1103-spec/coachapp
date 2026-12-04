import type { Plan } from '../../shared/plan';
import type { PlanInput } from '../../shared/rules/plan';
import type { AppDatabase } from '../db/open';

const nameCollator = new Intl.Collator('es', { sensitivity: 'base' });

const PLAN_COLUMNS = 'id, name, price_cents, currency, created_on, deactivated_on';

type DetailParameters = [string, number, string];

const detailParameters = (input: PlanInput): DetailParameters => [
  input.name,
  input.price.amountCents,
  input.price.currency,
];

export function insertPlan(db: AppDatabase, input: PlanInput, createdOn: string): Plan {
  return db
    .prepare<[...DetailParameters, string], Plan>(
      `INSERT INTO plans (name, price_cents, currency, created_on) VALUES (?, ?, ?, ?) RETURNING ${PLAN_COLUMNS}`,
    )
    .get(...detailParameters(input), createdOn) as Plan;
}

export function updatePlanDetails(db: AppDatabase, id: number, input: PlanInput): Plan | undefined {
  return db
    .prepare<[...DetailParameters, number], Plan>(
      `UPDATE plans SET name = ?, price_cents = ?, currency = ? WHERE id = ? RETURNING ${PLAN_COLUMNS}`,
    )
    .get(...detailParameters(input), id);
}

export function setPlanDeactivatedOn(
  db: AppDatabase,
  id: number,
  deactivatedOn: string | null,
): Plan | undefined {
  return db
    .prepare<[string | null, number], Plan>(
      `UPDATE plans SET deactivated_on = ? WHERE id = ? RETURNING ${PLAN_COLUMNS}`,
    )
    .get(deactivatedOn, id);
}

export function findPlanById(db: AppDatabase, id: number): Plan | undefined {
  return db.prepare<[number], Plan>(`SELECT ${PLAN_COLUMNS} FROM plans WHERE id = ?`).get(id);
}

export function listOtherPlanNames(db: AppDatabase, excludedId: number | null): string[] {
  return db
    .prepare<[number | null], string>('SELECT name FROM plans WHERE id IS NOT ?')
    .pluck()
    .all(excludedId);
}

const activeFirst = (plan: Plan): number => (plan.deactivated_on === null ? 0 : 1);

export function listPlans(db: AppDatabase): Plan[] {
  const plans = db.prepare<[], Plan>(`SELECT ${PLAN_COLUMNS} FROM plans ORDER BY id`).all();
  return plans.sort(
    (first, second) =>
      activeFirst(first) - activeFirst(second) ||
      nameCollator.compare(first.name, second.name) ||
      first.id - second.id,
  );
}
