export const WEEKDAYS = [
  { id: 1, letter: 'L', short: 'lun', name: 'lunes' },
  { id: 2, letter: 'K', short: 'mar', name: 'martes' },
  { id: 3, letter: 'M', short: 'mié', name: 'miércoles' },
  { id: 4, letter: 'J', short: 'jue', name: 'jueves' },
  { id: 5, letter: 'V', short: 'vie', name: 'viernes' },
  { id: 6, letter: 'S', short: 'sáb', name: 'sábado' },
  { id: 7, letter: 'D', short: 'dom', name: 'domingo' },
] as const;

export const NO_FIXED_DAY_LABEL = 'Sin día fijo';
export const EVERY_DAY_LABEL = 'Todos los días';

const WORKING_WEEK = '1,2,3,4,5';

export const capitalize = (text: string): string =>
  text.charAt(0).toLocaleUpperCase('es-CR') + text.slice(1);

export function weekdaysLabel(weekdays: readonly number[], whenEmpty: string): string {
  if (weekdays.length === 0) return whenEmpty;
  if (weekdays.length === WEEKDAYS.length) return EVERY_DAY_LABEL;
  if (weekdays.join() === WORKING_WEEK) return 'Lunes a viernes';
  const chosen = WEEKDAYS.filter(({ id }) => weekdays.includes(id));
  const [only] = chosen;
  if (chosen.length === 1 && only) return capitalize(only.name);
  return capitalize(chosen.map(({ short }) => short).join(', '));
}

export const toggleWeekday = (weekdays: readonly number[], weekday: number): number[] =>
  weekdays.includes(weekday)
    ? weekdays.filter((chosen) => chosen !== weekday)
    : [...weekdays, weekday].sort((first, second) => first - second);
