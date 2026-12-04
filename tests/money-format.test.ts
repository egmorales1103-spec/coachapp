import { describe, expect, it } from 'vitest';
import { formatMoney, formatMoneyParts } from '../src/renderer/src/money/money-format';

const NBSP = ' ';

describe('formato de montos', () => {
  it('muestra colones enteros sin «,00» y con espacio no separable de miles', () => {
    expect(formatMoney({ amountCents: 2_500_000, currency: 'CRC' })).toBe(`₡25${NBSP}000`);
    expect(formatMoney({ amountCents: 100, currency: 'CRC' })).toBe('₡1');
    expect(formatMoney({ amountCents: 100_000_000, currency: 'CRC' })).toBe(
      `₡1${NBSP}000${NBSP}000`,
    );
  });

  it('separa los céntimos cuando no son cero', () => {
    expect(formatMoneyParts({ amountCents: 2_556_740, currency: 'CRC' })).toEqual({
      whole: `₡25${NBSP}567`,
      cents: ',40',
    });
    expect(formatMoney({ amountCents: 2_556_740, currency: 'CRC' })).toBe(`₡25${NBSP}567,40`);
    expect(formatMoney({ amountCents: 5, currency: 'CRC' })).toBe('₡0,05');
  });

  it('no devuelve céntimos cuando el monto es entero', () => {
    expect(formatMoneyParts({ amountCents: 2_500_000, currency: 'CRC' })).toEqual({
      whole: `₡25${NBSP}000`,
      cents: null,
    });
  });
});
