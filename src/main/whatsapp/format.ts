import type { IsoDate } from '../../shared/rules/date';
import type { Money } from '../../shared/rules/money';

const LOCALE = 'es-CR';

const longDate = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeZone: 'UTC' });

export function formatReminderAmount({ amountCents, currency }: Money): string {
  const hasCents = amountCents % 100 !== 0;
  return new Intl.NumberFormat(LOCALE, { style: 'currency', currency })
    .formatToParts(amountCents / 100)
    .filter((part) => hasCents || (part.type !== 'decimal' && part.type !== 'fraction'))
    .map((part) => part.value)
    .join('');
}

export function formatReminderDate(date: IsoDate): string {
  return longDate.format(new Date(`${date}T00:00:00Z`));
}
