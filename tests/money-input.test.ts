import { describe, expect, it } from 'vitest';
import {
  COLONES_INPUT_MESSAGE,
  COLONES_TOO_LARGE_MESSAGE,
  groupThousands,
  MAX_WHOLE_COLONES,
  parseColonesInput,
} from '../src/renderer/src/money/money-input';
import { fail, ok } from '../src/shared/result';
import { MAX_AMOUNT_CENTS } from '../src/shared/rules/money';

describe('lectura de colones escritos por el coach', () => {
  it.each([
    ['25000'],
    ['25 000'],
    ['25.000'],
    ['25,000'],
    ['₡25 000'],
    ['₡ 25 000'],
    ['  25 000  '],
    ['25 000'],
    ['₡25 000'],
  ])('lee «%s» como 25 000 colones (2 500 000 céntimos)', (text) => {
    expect(parseColonesInput(text)).toEqual(ok(2_500_000));
  });

  it.each([
    ['1 000 000', 100_000_000],
    ['1.000.000', 100_000_000],
    ['1', 100],
    ['999', 99_900],
    ['007', 700],
  ])('lee «%s» como %i céntimos', (text, cents) => {
    expect(parseColonesInput(text)).toEqual(ok(cents));
  });

  it.each([
    [''],
    ['   '],
    ['₡'],
    ['0'],
    ['000'],
    ['0 000'],
    ['-5'],
    ['abc'],
    ['25,50'],
    ['25.5'],
    ['1.0000'],
    ['25 00'],
    ['2 5000'],
    ['1.000,000'],
    ['1 000.000'],
    ['25 000 ₡'],
    ['25000.00'],
    ['1e5'],
    ['２５０００'],
  ])('rechaza «%s» con el mensaje de colones sin céntimos', (text) => {
    expect(parseColonesInput(text)).toEqual(fail('price-not-colones', COLONES_INPUT_MESSAGE));
  });

  it('acepta el máximo de colones que cabe en MAX_AMOUNT_CENTS', () => {
    const result = parseColonesInput(String(MAX_WHOLE_COLONES));
    expect(result).toEqual(ok(MAX_WHOLE_COLONES * 100));
    expect(MAX_WHOLE_COLONES * 100).toBeLessThanOrEqual(MAX_AMOUNT_CENTS);
    expect(Number.isSafeInteger(MAX_WHOLE_COLONES * 100)).toBe(true);
  });

  it.each([
    [String(MAX_WHOLE_COLONES + 1)],
    [`${MAX_WHOLE_COLONES}0`],
    ['9'.repeat(40)],
    [groupThousands(MAX_WHOLE_COLONES + 1)],
  ])('rechaza «%s» por demasiado alto', (text) => {
    expect(parseColonesInput(text)).toEqual(fail('price-too-large', COLONES_TOO_LARGE_MESSAGE));
  });

  it('dice el máximo en el mensaje de precio demasiado alto', () => {
    expect(COLONES_TOO_LARGE_MESSAGE).toContain('₡90 071 992 547 409');
  });

  it('agrupa los miles con un espacio común', () => {
    expect(groupThousands(0)).toBe('0');
    expect(groupThousands(999)).toBe('999');
    expect(groupThousands(25000)).toBe('25 000');
    expect(groupThousands(1234567)).toBe('1 234 567');
  });
});
