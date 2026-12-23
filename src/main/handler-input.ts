import { readOwnField } from '../shared/own-field';
import { fail, type Result, type RuleError } from '../shared/result';
import { type IsoDate, parseIsoDate } from '../shared/rules/date';

const isPositiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function readId(input: unknown, field: string, missing: RuleError, invalid: RuleError) {
  const value = readOwnField(input, field);
  if (value === undefined || value === null) return { value: undefined, error: missing };
  return isPositiveId(value) ? { value, error: undefined } : { value: undefined, error: invalid };
}

export function readToday(today: () => string): Result<IsoDate> {
  const parsed = parseIsoDate(today());
  return parsed.ok
    ? parsed
    : fail(
        'today-invalid',
        'No se pudo leer la fecha de la computadora. Revisá la fecha y la hora en Windows.',
      );
}
