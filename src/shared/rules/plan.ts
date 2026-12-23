import { readOwnField } from '../own-field';
import { fail, ok, type Result, type RuleError } from '../result';
import { hasVisibleContent, trimBorderBlanks } from './contact';
import { type Money, parseMoney } from './money';

export const PLAN_NAME_MAX_LENGTH = 60;

export const PLAN_NAME_INPUT_MAX_LENGTH = 500;

export interface PlanInput {
  name: string;
  price: Money;
}

const planNameTooLong = () =>
  fail(
    'plan-name-too-long',
    `El nombre del plan no puede tener más de ${PLAN_NAME_MAX_LENGTH} caracteres.`,
  );

const INNER_INVISIBLES = /[\p{Cf}\u2800\u3164\u115F\u1160\uFFA0\u180E]/gu;

export const planNameKey = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(INNER_INVISIBLES, '')
    .toLocaleLowerCase('es')
    .replace(/\p{White_Space}+/gu, ' ')
    .trim();

export function validatePlanName(input: unknown): Result<string> {
  if (typeof input !== 'string') {
    return fail('plan-name-not-text', 'El nombre del plan debe ser texto.');
  }
  if (input.length > PLAN_NAME_INPUT_MAX_LENGTH) {
    return planNameTooLong();
  }
  const trimmed = trimBorderBlanks(input).normalize('NFC');
  if (!hasVisibleContent(trimmed)) {
    return fail('plan-name-empty', 'Escribí el nombre del plan.');
  }
  if ([...trimmed].length > PLAN_NAME_MAX_LENGTH) {
    return planNameTooLong();
  }
  if (/\p{Cc}/u.test(trimmed)) {
    return fail(
      'plan-name-invalid-characters',
      'El nombre del plan tiene caracteres de control que no se permiten.',
    );
  }
  return ok(trimmed);
}

export function validatePlanInput(input: unknown): Result<PlanInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return fail('plan-not-object', 'Los datos del plan no tienen el formato esperado.');
  }
  const errors: RuleError[] = [];
  const name = validatePlanName(readOwnField(input, 'name'));
  if (!name.ok) errors.push(...name.errors);
  const price = parseMoney(readOwnField(input, 'amountCents'), readOwnField(input, 'currency'));
  if (!price.ok) errors.push(...price.errors);
  if (!name.ok || !price.ok) return { ok: false, errors };
  return ok({ name: name.value, price: price.value });
}
