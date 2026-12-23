import { weekdayOf } from '../../../../shared/platform/programs';
import { addDays, type IsoDate, makeDate } from '../../../../shared/rules/date';

const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;

const dayFormat = new Intl.DateTimeFormat('es-CR', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const instantFormat = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' });
const yearFormat = new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium' });

const pad = (value: number): string => String(value).padStart(2, '0');

export const localDate = (instant: Date): IsoDate =>
  makeDate(instant.getFullYear(), instant.getMonth() + 1, instant.getDate());

export const clockLabel = (instant: Date): string =>
  `${pad(instant.getHours())}:${pad(instant.getMinutes())}`;

const TYPED_CLOCK = /^(\d{1,2})[:.]?(\d{2})?$/;

export function readClock(text: string): string | null {
  const [, hours, minutes = '00'] = TYPED_CLOCK.exec(text.trim()) ?? [];
  if (hours === undefined || Number(hours) > 23 || Number(minutes) > 59) return null;
  return `${hours.padStart(2, '0')}:${minutes}`;
}

export function dayLabel(date: string, today: IsoDate): string {
  if (date === today) return 'Hoy';
  if (date === addDays(today, -1)) return 'Ayer';
  const text = dayFormat.format(new Date(`${date}T00:00:00Z`)).replace(',', '');
  return text.charAt(0).toLocaleUpperCase('es-CR') + text.slice(1);
}

const SATURDAY = 6;

export function addBusinessDays(date: IsoDate, count: number): IsoDate {
  let day = date;
  for (let added = 0; added < count; ) {
    day = addDays(day, 1);
    if (weekdayOf(day) < SATURDAY) added += 1;
  }
  return day;
}

export function elapsedLabel(instant: string, now: Date): string {
  const moment = new Date(instant);
  const minutes = Math.floor((now.getTime() - moment.getTime()) / MINUTE_MS);
  if (minutes < 1) return 'hace un momento';
  if (minutes < MINUTES_PER_HOUR) return `hace ${minutes} min`;
  const today = localDate(now);
  const date = localDate(moment);
  if (date === today) return `hace ${Math.floor(minutes / MINUTES_PER_HOUR)} h`;
  if (date === addDays(today, -1)) return `ayer a las ${clockLabel(moment)}`;
  const format = moment.getFullYear() === now.getFullYear() ? instantFormat : yearFormat;
  return `el ${format.format(moment)}`;
}

export function deadlineLabel(instant: string, now: Date): string {
  const moment = new Date(instant);
  const today = localDate(now);
  const date = localDate(moment);
  if (date === today) return `hoy a las ${clockLabel(moment)}`;
  if (date === addDays(today, 1)) return `mañana a las ${clockLabel(moment)}`;
  return `el ${dayLabel(date, today).toLocaleLowerCase('es-CR')} a las ${clockLabel(moment)}`;
}

export function durationLabel(startedAt: string, finishedAt: string): string {
  const minutes = Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / MINUTE_MS);
  if (minutes < 1) return 'menos de 1 min';
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  const rest = minutes % MINUTES_PER_HOUR;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
