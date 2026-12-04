import { describe, expect, it } from 'vitest';
import {
  MAX_AMOUNT_CENTS,
  MEMBERSHIP_DAY_MAX,
  PLAN_NAME_INPUT_MAX_LENGTH,
  PLAN_NAME_MAX_LENGTH,
  planNameKey,
  validateMembership,
  validatePlanInput,
  validatePlanName,
} from '../src/shared/rules';

const codesOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? [] : (result.errors ?? []).map((error) => error.code);

describe('validatePlanName', () => {
  it('recorta los blancos de los extremos', () => {
    expect(validatePlanName('  Mensual  ')).toEqual({
      ok: true,
      value: 'Mensual',
    });
    expect(validatePlanName('\u200B\u00A0Mensual\u3000')).toEqual({
      ok: true,
      value: 'Mensual',
    });
  });

  it(`acepta ${PLAN_NAME_MAX_LENGTH} caracteres, aunque sean emojis`, () => {
    expect(validatePlanName('a'.repeat(PLAN_NAME_MAX_LENGTH)).ok).toBe(true);
    expect(validatePlanName('💪'.repeat(PLAN_NAME_MAX_LENGTH)).ok).toBe(true);
  });

  it('guarda en NFC y cuenta letras, no tildes sueltas (decisión 11)', () => {
    expect(validatePlanName('a\u0301'.repeat(31))).toEqual({
      ok: true,
      value: '\u00E1'.repeat(31),
    });
  });

  it.each([
    ['vacío', '', 'plan-name-empty'],
    ['solo espacios', '   ', 'plan-name-empty'],
    ['solo invisibles', '\u200B\u2800\u3164\uFEFF', 'plan-name-empty'],
    ['solo un unidor de grafemas', '\u034F', 'plan-name-empty'],
    ['solo un selector de variante', '\uFE0F', 'plan-name-empty'],
    ['solo un selector de variante suplementario', '\u{E0100}', 'plan-name-empty'],
    ['solo una vocal invisible jemer', '\u17B4', 'plan-name-empty'],
    ['solo un selector mongol', '\u180B', 'plan-name-empty'],
    ['unidor de grafemas entre espacios', ' \u034F ', 'plan-name-empty'],
    ['de 61 letras con tilde suelta', 'a\u0301'.repeat(61), 'plan-name-too-long'],
    ['con salto de línea interno', 'Men\nsual', 'plan-name-invalid-characters'],
    ['con NUL interno', 'Men\u0000sual', 'plan-name-invalid-characters'],
    ['de 61 caracteres', 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1), 'plan-name-too-long'],
    ['enorme', ' '.repeat(PLAN_NAME_INPUT_MAX_LENGTH + 1), 'plan-name-too-long'],
    ['número', 5, 'plan-name-not-text'],
    ['null', null, 'plan-name-not-text'],
    ['undefined', undefined, 'plan-name-not-text'],
  ])('rechaza el nombre %s', (_label, name, code) => {
    expect(codesOf(validatePlanName(name))).toEqual([code]);
  });
});

describe('planNameKey (decisión 3)', () => {
  it.each([
    ['Mensual', 'mensual'],
    ['Mensual', 'MENSUAL'],
    ['Básico', 'BÁSICO'],
    ['Básico', 'Basico'],
    ['Básico', 'BASICO'],
    ['Plan  Básico', 'plan básico'],
    ['Plan\u00A0\u2003Básico', 'plan basico'],
    ['Niño', 'Nino'],
    ['Básico', 'Ba\u0301sico'],
    ['ÉLITE', 'élite'],
    ['Mensual', 'Men\u200Bsual'],
    ['Mensual', 'Men\u00ADsual'],
    ['Mensual', 'Mens\u202Eual'],
    ['Mensual', '\uFF2D\uFF25\uFF2E\uFF33\uFF35\uFF21\uFF2C'],
    ['Fit', '\uFB01t'],
    ['PlanBásico', 'Plan\u3164Básico'],
    ['Plan Básico', 'Plan\u2028Básico'],
  ])('%j y %j tienen la misma clave', (first, second) => {
    expect(planNameKey(first)).toBe(planNameKey(second));
  });

  it.each([
    ['Mensual', 'Mensual 2027'],
    ['Básico', 'Básica'],
    ['Plan Básico', 'PlanBásico'],
    ['Plan Básico', 'Plan\u3164Básico'],
    ['Mensual', '\u041C\u0435nsual'],
  ])(
    '%j y %j tienen claves distintas: el relleno U+3164 se quita y no cuenta como espacio; los homoglifos cirílicos quedan fuera del MVP',
    (first, second) => {
      expect(planNameKey(first)).not.toBe(planNameKey(second));
    },
  );
});

describe('validatePlanInput', () => {
  it('acepta nombre y precio en céntimos CRC', () => {
    expect(
      validatePlanInput({
        name: ' Mensual ',
        amountCents: 2_500_000,
        currency: 'CRC',
      }),
    ).toEqual({
      ok: true,
      value: {
        name: 'Mensual',
        price: { amountCents: 2_500_000, currency: 'CRC' },
      },
    });
    expect(
      validatePlanInput({
        name: 'Tope',
        amountCents: MAX_AMOUNT_CENTS,
        currency: 'CRC',
      }).ok,
    ).toBe(true);
  });

  it.each([
    ['cero', 0, 'CRC', ['price-not-positive']],
    ['negativo', -100, 'CRC', ['price-not-positive']],
    ['con decimales', 1500.5, 'CRC', ['price-not-integer']],
    ['como texto', '1500', 'CRC', ['price-not-integer']],
    ['en notación científica', '1e3', 'CRC', ['price-not-integer']],
    ['mayor que el tope', MAX_AMOUNT_CENTS + 1, 'CRC', ['price-not-integer']],
    ['infinito', Number.POSITIVE_INFINITY, 'CRC', ['price-not-integer']],
    ['faltante', undefined, 'CRC', ['price-not-integer']],
    ['en dólares', 1500, 'USD', ['currency-invalid']],
    ['sin moneda', 1500, undefined, ['currency-invalid']],
    ['en crc minúscula', 1500, 'crc', ['currency-invalid']],
  ])('rechaza el precio %s', (_label, amountCents, currency, codes) => {
    expect(codesOf(validatePlanInput({ name: 'Mensual', amountCents, currency }))).toEqual(codes);
  });

  it('devuelve juntos los problemas del nombre y del precio', () => {
    expect(codesOf(validatePlanInput({ name: '', amountCents: 0, currency: 'USD' }))).toEqual([
      'plan-name-empty',
      'price-not-positive',
      'currency-invalid',
    ]);
  });

  it.each([null, undefined, 'Mensual', [], 5])(
    'rechaza la entrada %j que no es un objeto',
    (input) => {
      expect(codesOf(validatePlanInput(input))).toEqual(['plan-not-object']);
    },
  );

  it('no lee campos heredados del prototipo', () => {
    const inherited = Object.create({
      name: 'Mensual',
      amountCents: 1500,
      currency: 'CRC',
    });
    expect(validatePlanInput(inherited).ok).toBe(false);
  });
});

describe('mensaje del día de la membresía', () => {
  it('usa MEMBERSHIP_DAY_MAX', () => {
    const result = validateMembership({
      startDate: '2027-01-15',
      dayOfMonth: 0,
      amountCents: 1,
      currency: 'CRC',
    });
    expect(result.ok ? '' : result.errors[0]?.message).toBe(
      `El día de la membresía debe ser un entero entre 1 y ${MEMBERSHIP_DAY_MAX}.`,
    );
  });
});
