import { fail, type Result } from './result';
import type { Currency } from './rules/money';

export interface Plan {
  id: number;
  name: string;
  price_cents: number;
  currency: Currency;
  created_on: string;
  deactivated_on: string | null;
}

export const DUPLICATE_PLAN_NAME_CODE = 'duplicate-plan-name';

export const duplicatePlanName = (): Result<never> =>
  fail(
    DUPLICATE_PLAN_NAME_CODE,
    'Ya hay un plan con este nombre, activo o desactivado. Elegí otro nombre o reactivá ese plan.',
  );
