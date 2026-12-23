import { addDays, type IsoDate, makeDate } from '../shared/rules/date';

const LOCALE = 'es-CR';
const GRAMS_PER_KILO = 1000;

const asUtc = (date: IsoDate): Date => new Date(`${date}T00:00:00Z`);
const dateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' });

const longDay = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = dateFormat({ day: 'numeric', month: 'short' });
const shortDayWithYear = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const monthAndYear = dateFormat({ month: 'long', year: 'numeric' });
const clockTime = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' });
const kilosFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 });

export const WEEKDAY_NAMES = [
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
] as const;

export const capitalize = (text: string): string =>
  text.charAt(0).toLocaleUpperCase(LOCALE) + text.slice(1);

export const localDateOf = (instant: Date): IsoDate =>
  makeDate(instant.getFullYear(), instant.getMonth() + 1, instant.getDate());

export const weekdayName = (weekday: number): string => WEEKDAY_NAMES[weekday - 1] ?? '';

export const formatLongDay = (date: IsoDate): string =>
  capitalize(longDay.format(asUtc(date)).replace(',', ''));

export const formatMonth = (date: IsoDate): string =>
  capitalize(monthAndYear.format(asUtc(date)).replace(' de ', ' '));

export function formatDay(date: IsoDate, today: IsoDate): string {
  if (date === today) return 'hoy';
  if (date === addDays(today, -1)) return 'ayer';
  if (date === addDays(today, 1)) return 'mañana';
  const format = date.slice(0, 4) === today.slice(0, 4) ? shortDay : shortDayWithYear;
  return format.format(asUtc(date)).replaceAll(' de ', ' ');
}

export function formatDayWithArticle(date: IsoDate, today: IsoDate): string {
  const day = formatDay(date, today);
  return /^\d/.test(day) ? `el ${day}` : day;
}

export const formatTime = (time: string): string => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return clockTime.format(new Date(2000, 0, 1, hours, minutes));
};

export function formatWeekdays(weekdays: readonly number[]): string {
  if (weekdays.length === 0) return 'Sin día fijo';
  if (weekdays.length === 7) return 'Todos los días';
  const names = weekdays.map(weekdayName);
  const last = names.at(-1) ?? '';
  return capitalize(names.length === 1 ? last : `${names.slice(0, -1).join(', ')} y ${last}`);
}

export const formatKilos = (grams: number): string => kilosFormat.format(grams / GRAMS_PER_KILO);

export const formatLoad = (grams: number | null): string =>
  grams === null ? 'sin peso' : `${formatKilos(grams)} kg`;

export function parseKilos(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d{1,4}(?:\.\d{1,3})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * GRAMS_PER_KILO);
}

export function formatCountdown(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export const formatRest = (seconds: number): string =>
  seconds === 0 ? 'sin descanso' : seconds < 60 ? `${seconds} s` : formatCountdown(seconds * 1000);

export function formatDuration(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const remainder = minutes % 60;
  return remainder === 0
    ? `${Math.floor(minutes / 60)} h`
    : `${Math.floor(minutes / 60)} h ${remainder} min`;
}

export const countOf = (count: number, singular: string, plural: string): string =>
  `${count} ${count === 1 ? singular : plural}`;

export const formatReps = (min: number, max: number): string =>
  min === max ? String(min) : `${min} a ${max}`;
