import { fail, ok, type Result } from '../../../shared/result';
import { MAX_AMOUNT_CENTS } from '../../../shared/rules/money';

export function groupThousands(wholeAmount: number): string {
  return String(wholeAmount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export const MAX_WHOLE_COLONES = Math.floor(MAX_AMOUNT_CENTS / 100);

export const COLONES_INPUT_MESSAGE =
  'Escribí el precio en colones, sin céntimos (por ejemplo, 25 000).';

export const COLONES_TOO_LARGE_MESSAGE = `El precio es demasiado alto: el máximo es ₡${groupThousands(MAX_WHOLE_COLONES)}. Revisá cuántos dígitos escribiste.`;

const CURRENCY_SIGN = /^₡\s*/u;
const SPACE_SEPARATORS = /[  ]/gu;
const PLAIN_DIGITS = /^\d+$/;
const GROUPED_DIGITS = /^\d{1,3}([ .,])\d{3}(?:\1\d{3})*$/;

function digitsOf(text: string): string | null {
  const withoutSign = text.trim().replace(SPACE_SEPARATORS, ' ').replace(CURRENCY_SIGN, '');
  if (PLAIN_DIGITS.test(withoutSign)) return withoutSign;
  if (GROUPED_DIGITS.test(withoutSign)) return withoutSign.replace(/[ .,]/g, '');
  return null;
}

export function parseColonesInput(text: string): Result<number> {
  const digits = digitsOf(text);
  if (digits === null) return fail('price-not-colones', COLONES_INPUT_MESSAGE);
  const significantDigits = digits.replace(/^0+/, '');
  if (significantDigits.length === 0) return fail('price-not-colones', COLONES_INPUT_MESSAGE);
  const tooManyDigits = significantDigits.length > String(MAX_WHOLE_COLONES).length;
  if (tooManyDigits || Number(significantDigits) > MAX_WHOLE_COLONES) {
    return fail('price-too-large', COLONES_TOO_LARGE_MESSAGE);
  }
  return ok(Number(significantDigits) * 100);
}
