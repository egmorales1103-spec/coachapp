import { fail, type Result } from '../shared/result';
import { type IsoDate, parseIsoDate } from '../shared/rules/date';

export function localToday(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function readToday(today: () => string): Result<IsoDate> {
  const parsed = parseIsoDate(today());
  return parsed.ok
    ? parsed
    : fail('today-invalid', 'No se pudo leer la fecha de la computadora. Revisá el reloj.');
}
