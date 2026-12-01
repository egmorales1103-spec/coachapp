import type { Result, RuleError } from '../result';
import { dateParts, type IsoDate, parseIsoDate } from './date';
import { type Money, parseMoney } from './money';

export interface Membership {
  startDate: IsoDate;
  dayOfMonth: number; // día de la fecha límite (D26); editable, 1 a 31
  price: Money; // se conserva con el precio con que se creó
}

// D26: una membresía es incompleta si su fecha o su precio no son válidos.
// `dayOfMonth` opcional: por defecto es el día de inicio (D4).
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
  // La entrada viene de la interfaz: puede faltar entera, y eso es «incompleta», no un fallo.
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
      input.dayOfMonth > 31
    ) {
      errors.push({
        code: 'day-invalid',
        message: 'El día de la membresía debe ser un entero entre 1 y 31.',
      });
    } else {
      dayOfMonth = input.dayOfMonth;
    }
  }
  if (errors.length > 0 || !start.ok || !price.ok) return { ok: false, errors };
  return { ok: true, value: { startDate: start.value, dayOfMonth, price: price.value } };
}
