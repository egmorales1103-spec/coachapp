import { ok, type Result } from '../result';

// Dinero en enteros (céntimos) con su moneda; nunca decimales (CLAUDE.md, D12).
export interface Money {
  amountCents: number;
  currency: string; // código de 3 letras mayúsculas, p. ej. 'CRC' o 'USD'
}

// Recibe `unknown` porque el dato llega de la interfaz y no es confiable.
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
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    errors.push({
      code: 'currency-invalid',
      message: 'Falta la moneda (3 letras, por ejemplo CRC).',
    });
  }
  if (errors.length > 0) return { ok: false, errors };
  return ok({ amountCents: amountCents as number, currency: currency as string });
}
