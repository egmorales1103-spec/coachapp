import { fail, ok, type Result } from '../result';

// Las fechas son texto 'AAAA-MM-DD', no `Date`: un `Date` lleva hora y zona
// horaria, y a las 11 de la noche en Costa Rica ya es «mañana» en UTC.
// Con texto, el día calendario nunca se desplaza.
export type IsoDate = string & { readonly __brand: 'IsoDate' };
// Periodo = mes calendario, 'AAAA-MM'.
export type Period = string & { readonly __brand: 'Period' };

const DATE_FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;

export function daysInMonth(year: number, month: number): number {
  // Día 0 del mes siguiente = último día de este mes (cubre bisiestos).
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseIsoDate(input: unknown): Result<IsoDate> {
  const match = typeof input === 'string' ? DATE_FORMAT.exec(input) : null;
  if (!match) return fail('date-format', 'La fecha debe tener el formato AAAA-MM-DD.');
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Rango 2000–2100: evita el caso raro de Date.UTC con años < 100 y que un
  // año 9999 haga crecer sin fin el recorrido de periodos (hallazgo del verificador).
  if (
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month)
  ) {
    return fail('date-invalid', 'La fecha no existe en el calendario.');
  }
  return ok(input as IsoDate);
}

export function dateParts(date: IsoDate): { year: number; month: number; day: number } {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

export function makeDate(year: number, month: number, day: number): IsoDate {
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}` as IsoDate;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const { year, month, day } = dateParts(date);
  const moved = new Date(Date.UTC(year, month - 1, day + days));
  return makeDate(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate());
}

export const periodOf = (date: IsoDate): Period => date.slice(0, 7) as Period;

export function nextPeriod(period: Period): Period {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return (
    month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`
  ) as Period;
}

// Las fechas ISO se ordenan igual como texto que como calendario.
export const isBefore = (a: IsoDate, b: IsoDate): boolean => a < b;
