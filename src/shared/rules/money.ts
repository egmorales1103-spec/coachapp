import { ok, type Result } from '../result';

export const ACCEPTED_CURRENCIES = ['CRC'] as const;

export const MAX_AMOUNT_CENTS = Number.MAX_SAFE_INTEGER;

export type Currency = (typeof ACCEPTED_CURRENCIES)[number];

export interface Money {
  amountCents: number;
  currency: Currency;
}

function isAcceptedCurrency(currency: unknown): currency is Currency {
  return ACCEPTED_CURRENCIES.some((accepted) => accepted === currency);
}

export function parseMoney(amountCents: unknown, currency: unknown): Result<Money> {
  const errors = [];
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents)) {
    errors.push({
      code: 'price-not-integer',
      message: 'El precio debe ser un número entero de céntimos.',
    });
  } else if (amountCents <= 0) {
    errors.push({ code: 'price-not-positive', message: 'El precio debe ser mayor que cero.' });
  }
  if (!isAcceptedCurrency(currency)) {
    errors.push({
      code: 'currency-invalid',
      message: 'La moneda debe ser colones (CRC).',
    });
  }
  if (errors.length > 0 || !isAcceptedCurrency(currency)) return { ok: false, errors };
  return ok({ amountCents: amountCents as number, currency });
}
