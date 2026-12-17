import Database from 'better-sqlite3-multiple-ciphers';
import { readOwnField } from '../../shared/own-field';
import { duplicatePlanName, type Plan } from '../../shared/plan';
import { fail, ok, type Result } from '../../shared/result';
import { planNameKey, validatePlanInput } from '../../shared/rules/plan';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import type { LogArea } from '../error-log/entry';
import { logFailure } from '../error-log/error-log';
import {
  findPlanById,
  insertPlan,
  listOtherPlanNames,
  listPlans,
  setPlanDeactivatedOn,
  updatePlanDetails,
} from './repository';

const saveFailed = () =>
  fail(
    'plan-save-failed',
    'No se pudo guardar el plan. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const planNotFound = () => fail('plan-not-found', 'No se encontró el plan.');

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Database.SqliteError && error.code === 'SQLITE_CONSTRAINT_UNIQUE';

const saveFailure = (channel: LogArea, error: unknown): Result<never> =>
  isUniqueViolation(error) ? duplicatePlanName() : logFailure(channel, error, saveFailed());

function validatePlanId(input: unknown): Result<number> {
  const id = readOwnField(input, 'id');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return fail('plan-id-invalid', 'El identificador del plan no es válido.');
  }
  return ok(id);
}

const nameIsTaken = (db: AppDatabase, name: string, excludedId: number | null): boolean => {
  const key = planNameKey(name);
  return listOtherPlanNames(db, excludedId).some((other) => planNameKey(other) === key);
};

export function createPlanHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Plan> {
  try {
    const plan = validatePlanInput(input);
    if (!plan.ok) return plan;
    const createdOn = today();
    return db
      .transaction((): Result<Plan> => {
        if (nameIsTaken(db, plan.value.name, null)) return duplicatePlanName();
        return ok(insertPlan(db, plan.value, createdOn));
      })
      .immediate();
  } catch (error) {
    return saveFailure('plans:create', error);
  }
}

export function updatePlanHandler(db: AppDatabase, input: unknown): Result<Plan> {
  try {
    const id = validatePlanId(input);
    if (!id.ok) return id;
    const plan = validatePlanInput(input);
    if (!plan.ok) return plan;
    return db
      .transaction((): Result<Plan> => {
        if (findPlanById(db, id.value) === undefined) return planNotFound();
        if (nameIsTaken(db, plan.value.name, id.value)) return duplicatePlanName();
        const updated = updatePlanDetails(db, id.value, plan.value);
        return updated === undefined ? planNotFound() : ok(updated);
      })
      .immediate();
  } catch (error) {
    return saveFailure('plans:update', error);
  }
}

export function listPlansHandler(db: AppDatabase): Result<Plan[]> {
  try {
    return ok(listPlans(db));
  } catch (error) {
    return logFailure(
      'plans:list',
      error,
      fail('plan-list-failed', 'No se pudieron cargar los planes. Intentá de nuevo.'),
    );
  }
}

function changeActivation(
  channel: LogArea,
  db: AppDatabase,
  input: unknown,
  deactivatedOn: () => string | null,
): Result<Plan> {
  try {
    const id = validatePlanId(input);
    if (!id.ok) return id;
    const newValue = deactivatedOn();
    return db
      .transaction((): Result<Plan> => {
        const current = findPlanById(db, id.value);
        if (current === undefined) return planNotFound();
        if ((current.deactivated_on === null) === (newValue === null)) return ok(current);
        const updated = setPlanDeactivatedOn(db, id.value, newValue);
        return updated === undefined ? planNotFound() : ok(updated);
      })
      .immediate();
  } catch (error) {
    return logFailure(channel, error, saveFailed());
  }
}

export function deactivatePlanHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Plan> {
  return changeActivation('plans:deactivate', db, input, today);
}

export function reactivatePlanHandler(db: AppDatabase, input: unknown): Result<Plan> {
  return changeActivation('plans:reactivate', db, input, () => null);
}
