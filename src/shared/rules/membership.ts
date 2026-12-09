import { fail, ok, type Result, type RuleError } from '../result';
import { dateParts, type IsoDate, parseIsoDate } from './date';
import { type Money, parseMoney } from './money';

export const MEMBERSHIP_DAY_MAX = 31;

export interface Membership {
  startDate: IsoDate;
  dayOfMonth: number;
  price: Money;
}

export function validateMembership(
  rawInput:
    | {
        startDate: unknown;
        dayOfMonth?: unknown;
        amountCents: unknown;
        currency: unknown;
      }
    | null
    | undefined,
): Result<Membership> {
  const input = rawInput ?? { startDate: undefined, amountCents: undefined, currency: undefined };
  const errors: RuleError[] = [];
  const start = parseIsoDate(input.startDate);
  if (!start.ok) errors.push(...start.errors);
  const price = parseMoney(input.amountCents, input.currency);
  if (!price.ok) errors.push(...price.errors);

  let dayOfMonth = start.ok ? dateParts(start.value).day : 0;
  if (input.dayOfMonth !== undefined) {
    if (
      typeof input.dayOfMonth !== 'number' ||
      !Number.isInteger(input.dayOfMonth) ||
      input.dayOfMonth < 1 ||
      input.dayOfMonth > MEMBERSHIP_DAY_MAX
    ) {
      errors.push({
        code: 'day-invalid',
        message: `El día de la membresía debe ser un entero entre 1 y ${MEMBERSHIP_DAY_MAX}.`,
      });
    } else {
      dayOfMonth = input.dayOfMonth;
    }
  }
  if (errors.length > 0 || !start.ok || !price.ok) return { ok: false, errors };
  return { ok: true, value: { startDate: start.value, dayOfMonth, price: price.value } };
}

export function validateClosingDate(closedOn: unknown, today: IsoDate): Result<IsoDate> {
  if (closedOn === undefined || closedOn === null || closedOn === '') {
    return fail('closed-on-required', 'Elegí la fecha de cierre de la membresía.');
  }
  const parsed = parseIsoDate(closedOn);
  if (!parsed.ok) return parsed;
  if (parsed.value > today) {
    return fail('closed-on-future', 'La fecha de cierre no puede ser posterior a hoy.');
  }
  return ok(parsed.value);
}
