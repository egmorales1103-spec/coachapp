import type { Money } from '../../../shared/rules/money';

export type MoneyParts = { whole: string; cents: string | null };

const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(currency: string): Intl.NumberFormat {
  const cached = formatters.get(currency);
  if (cached) return cached;
  const created = new Intl.NumberFormat('es-CR', { style: 'currency', currency });
  formatters.set(currency, created);
  return created;
}

export function formatMoneyParts({ amountCents, currency }: Money): MoneyParts {
  const parts = formatterFor(currency).formatToParts(amountCents / 100);
  const isCentsPart = (type: string) => type === 'decimal' || type === 'fraction';
  const whole = parts
    .filter((part) => !isCentsPart(part.type))
    .map((part) => part.value)
    .join('');
  const cents = parts
    .filter((part) => isCentsPart(part.type))
    .map((part) => part.value)
    .join('');
  return { whole, cents: amountCents % 100 === 0 ? null : cents };
}

export function formatMoney(money: Money): string {
  const { whole, cents } = formatMoneyParts(money);
  return cents === null ? whole : `${whole}${cents}`;
}
