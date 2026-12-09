import type { Currency } from '../../shared/rules/money';

export interface ChargeTotal {
  totalCents: number;
  currency: Currency;
}

interface Amounted {
  amount_cents: number;
  currency: Currency;
}

export function sumChargeAmounts(
  charges: readonly Amounted[],
  emptyCurrency: Currency,
): ChargeTotal {
  const currency = charges[0]?.currency ?? emptyCurrency;
  let totalCents = 0;
  for (const charge of charges) {
    if (charge.currency !== currency) throw new Error('los cobros mezclan monedas');
    totalCents += charge.amount_cents;
    if (!Number.isSafeInteger(totalCents))
      throw new Error('el total de cobros no es un entero seguro');
  }
  return { totalCents, currency };
}
