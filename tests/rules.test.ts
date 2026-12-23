import { describe, expect, it } from 'vitest';
import {
  chargeStatus,
  dueDateOf,
  generateCharges,
  type IsoDate,
  MAX_YEAR,
  type Membership,
  MIN_YEAR,
  type Period,
  parseIsoDate,
  parseMoney,
  previewChargeCount,
  validateMembership,
} from '../src/shared/rules';

const d = (s: string) => s as IsoDate;
const p = (s: string) => s as Period;
const membership = (startDate: string, dayOfMonth?: number): Membership => {
  const r = validateMembership({ startDate, dayOfMonth, amountCents: 5_000_000, currency: 'CRC' });
  if (!r.ok) throw new Error('membresía de prueba inválida');
  return r.value;
};
const periodsOf = (m: Membership, today: string, existing: Period[] = []) =>
  generateCharges(m, existing, d(today), null).charges.map((c) => c.period);

describe('fecha límite (D4, D26)', () => {
  it('día 31 se ajusta al último día de meses cortos y de febrero', () => {
    expect(dueDateOf(p('2027-04'), 31)).toBe('2027-04-30');
    expect(dueDateOf(p('2027-02'), 31)).toBe('2027-02-28');
    expect(dueDateOf(p('2028-02'), 31)).toBe('2028-02-29');
    expect(dueDateOf(p('2027-01'), 31)).toBe('2027-01-31');
  });
  it('días 29 y 30 se ajustan solo cuando el mes no los tiene', () => {
    expect(dueDateOf(p('2027-02'), 29)).toBe('2027-02-28');
    expect(dueDateOf(p('2028-02'), 29)).toBe('2028-02-29');
    expect(dueDateOf(p('2027-02'), 30)).toBe('2027-02-28');
    expect(dueDateOf(p('2027-03'), 30)).toBe('2027-03-30');
    expect(dueDateOf(p('2027-03'), 31)).toBe('2027-03-31');
  });
  it('inicio el 29, 30 y 31 de enero: febrero cae el 28 y marzo vuelve al día completo', () => {
    for (const day of [29, 30, 31]) {
      const m = membership(`2027-01-${day}`);
      const dues = generateCharges(m, [], d('2027-03-31'), null).charges.map((c) => c.dueDate);
      expect(dues).toEqual([`2027-01-${day}`, '2027-02-28', `2027-03-${day}`]);
    }
  });
});

describe('generar cobros (D2, D5, D20, D25)', () => {
  it('inicio hoy: un cobro, que vence hoy', () => {
    const r = generateCharges(membership('2027-01-31'), [], d('2027-01-31'), null);
    expect(r.charges).toHaveLength(1);
    expect(r.charges[0]?.dueDate).toBe('2027-01-31');
  });
  it('el cobro nace 7 días antes: el 24 no, el 25 sí', () => {
    const m = membership('2027-02-01');
    expect(periodsOf(m, '2027-01-24')).toEqual([]);
    expect(periodsOf(m, '2027-01-25')).toEqual(['2027-02']);
  });
  it('inicio futuro: sin cobros a más de 7 días; con 1 dentro de la ventana', () => {
    const m = membership('2027-03-20');
    expect(previewChargeCount(m, d('2027-03-01'))).toBe(0);
    expect(previewChargeCount(m, d('2027-03-13'))).toBe(1);
  });
  it('varios meses sin abrir: genera todos los que faltan', () => {
    const m = membership('2027-01-31');
    const r = generateCharges(m, [p('2027-01')], d('2027-04-30'), null);
    expect(r.charges.map((c) => c.dueDate)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('inicio pasado: la vista previa cuenta todos los cobros', () => {
    expect(previewChargeCount(membership('2027-01-15'), d('2027-03-10'))).toBe(3);
  });
  it('abrir dos veces el mismo día no crea cobros nuevos', () => {
    const m = membership('2027-01-31');
    const first = generateCharges(m, [], d('2027-03-15'), null).charges;
    const again = generateCharges(
      m,
      first.map((c) => c.period),
      d('2027-03-15'),
      d('2027-03-15'),
    );
    expect(again.charges).toEqual([]);
  });
  it('un periodo anulado ocupa su lugar y no se regenera (D27)', () => {
    expect(periodsOf(membership('2027-01-10'), '2027-03-10', [p('2027-02')])).toEqual([
      '2027-01',
      '2027-03',
    ]);
  });
  it('cambio de año: diciembre pasa a enero', () => {
    expect(periodsOf(membership('2026-12-15'), '2027-01-09')).toEqual(['2026-12', '2027-01']);
  });
  it('día editado aplica a los siguientes; el primer mes vence el día de inicio (D5)', () => {
    const r = generateCharges(membership('2027-01-15', 10), [], d('2027-02-20'), null);
    expect(r.charges.map((c) => c.dueDate)).toEqual(['2027-01-15', '2027-02-10']);
  });
  it('día editado antes del inicio no agrega un cobro extra en el primer mes', () => {
    const r = generateCharges(membership('2027-01-20', 10), [], d('2027-02-20'), null);
    expect(r.charges.map((c) => c.period)).toEqual(['2027-01', '2027-02']);
    expect(r.charges.map((c) => c.dueDate)).toEqual(['2027-01-20', '2027-02-10']);
  });
  it('primer mes aún sin cobro y día editado: igual vence el día de inicio', () => {
    const m = membership('2027-03-20', 5);
    expect(generateCharges(m, [], d('2027-03-01'), null).charges).toEqual([]);
    const r = generateCharges(m, [], d('2027-03-13'), null);
    expect(r.charges.map((c) => c.dueDate)).toEqual(['2027-03-20']);
  });
  it('reloj retrocedido: sin cobros y con aviso (D20)', () => {
    const r = generateCharges(membership('2027-01-10'), [], d('2027-02-01'), d('2027-02-05'));
    expect(r.charges).toEqual([]);
    expect(r.warning).toMatch(/reloj/);
  });
  it('reloj igual a la última vez: funciona normal', () => {
    expect(
      generateCharges(membership('2027-01-10'), [], d('2027-01-10'), d('2027-01-10')).warning,
    ).toBeNull();
  });
});

describe('estado del cobro (D3, D11, D27)', () => {
  const status = (c: { paidOn?: IsoDate | null; voided?: boolean }, today: string) =>
    chargeStatus(
      { dueDate: d('2027-03-10'), paidOn: c.paidOn ?? null, voided: c.voided ?? false },
      d(today),
    );
  it('pendiente hasta el día de la fecha límite; vencido al día siguiente', () => {
    expect(status({}, '2027-03-09')).toEqual({ ok: true, value: 'pendiente' });
    expect(status({}, '2027-03-10')).toEqual({ ok: true, value: 'pendiente' });
    expect(status({}, '2027-03-11')).toEqual({ ok: true, value: 'vencido' });
  });
  it('pagado y anulado ganan sobre la fecha', () => {
    expect(status({ paidOn: d('2027-03-02') }, '2027-06-01')).toEqual({
      ok: true,
      value: 'pagado',
    });
    expect(status({ voided: true }, '2027-06-01')).toEqual({ ok: true, value: 'anulado' });
  });
  it('pagado y anulado a la vez es un dato inconsistente', () => {
    expect(status({ paidOn: d('2027-03-02'), voided: true }, '2027-03-02').ok).toBe(false);
  });
});

describe('datos inválidos o faltantes', () => {
  it('precio 0, negativo, decimal, texto o no finito se rechazan', () => {
    for (const bad of [
      0,
      -100,
      12.5,
      '5000',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
      undefined,
    ]) {
      expect(parseMoney(bad, 'CRC').ok).toBe(false);
    }
    expect(parseMoney(1, 'CRC').ok).toBe(true);
  });
  it('moneda faltante o mal escrita se rechaza', () => {
    for (const bad of [undefined, '', 'crc', 'COLONES', 5])
      expect(parseMoney(100, bad).ok).toBe(false);
  });
  it('solo se aceptan colones (CRC); otras monedas válidas se rechazan', () => {
    for (const other of ['USD', 'EUR', 'CRX']) {
      const r = parseMoney(100, other);
      expect(r.ok ? [] : r.errors.map((e) => e.code)).toEqual(['currency-invalid']);
    }
    const crc = parseMoney(100, 'CRC');
    expect(crc.ok && crc.value.currency).toBe('CRC');
  });
  it('fechas inexistentes o mal escritas se rechazan', () => {
    for (const bad of [
      '2027-02-29',
      '2027-13-01',
      '2027-1-1',
      '27-01-01',
      '2027-04-31',
      '',
      null,
      new Date(),
    ]) {
      expect(parseIsoDate(bad).ok).toBe(false);
    }
    expect(parseIsoDate('2028-02-29').ok).toBe(true);
  });

  it.each<[string, string, boolean, string | null]>([
    ['un año antes del mínimo', '1999-12-31', false, 'date-out-of-range'],
    ['el primer día del mínimo', '2000-01-01', true, null],
    ['el último día del máximo', `${MAX_YEAR}-12-31`, true, null],
    ['un año después del máximo', '2101-01-01', false, 'date-out-of-range'],
  ])('borde %s (%s)', (_label, value, accepted, code) => {
    const result = parseIsoDate(value);
    expect(result.ok).toBe(accepted);
    if (!result.ok) expect(result.errors[0]?.code).toBe(code);
  });

  it('un año fuera de rango da date-out-of-range con el mensaje del rango; una fecha imposible sigue dando date-invalid', () => {
    const outOfRange = parseIsoDate('0001-01-01');
    expect(!outOfRange.ok && outOfRange.errors[0]).toEqual({
      code: 'date-out-of-range',
      message: `La fecha está fuera del rango que acepta la app: el año tiene que estar entre ${MIN_YEAR} y ${MAX_YEAR}.`,
    });
    const impossible = parseIsoDate('2026-02-30');
    expect(!impossible.ok && impossible.errors[0]).toEqual({
      code: 'date-invalid',
      message: 'La fecha no existe en el calendario.',
    });
    const badFormat = parseIsoDate('22/12/2026');
    expect(!badFormat.ok && badFormat.errors[0]?.code).toBe('date-format');
  });
  it('membresía incompleta devuelve todos los problemas juntos (D26)', () => {
    const r = validateMembership({ startDate: '2027-02-30', amountCents: 0, currency: undefined });
    expect(r.ok ? [] : r.errors.map((e) => e.code)).toEqual([
      'date-invalid',
      'price-not-positive',
      'currency-invalid',
    ]);
  });
  it('día de la membresía fuera de 1 a 31 se rechaza; por defecto es el día de inicio', () => {
    for (const bad of [0, 32, 1.5, '15']) {
      const r = validateMembership({
        startDate: '2027-01-15',
        dayOfMonth: bad,
        amountCents: 1,
        currency: 'CRC',
      });
      expect(r.ok).toBe(false);
    }
    expect(membership('2027-01-31').dayOfMonth).toBe(31);
  });
});

describe('hallazgos del verificador independiente', () => {
  it('un año absurdo (9999) se rechaza en vez de colgar el recorrido de periodos', () => {
    expect(parseIsoDate('9999-12-31').ok).toBe(false);
    expect(parseIsoDate('2100-12-31').ok).toBe(true);
  });
  it('paidOn ausente (undefined) no cuenta como pagado', () => {
    const charge = { dueDate: d('2027-03-10'), voided: false } as unknown as Parameters<
      typeof chargeStatus
    >[0];
    expect(chargeStatus(charge, d('2027-03-01'))).toEqual({ ok: true, value: 'pendiente' });
  });
  it('membresía null o undefined es incompleta, no un error del programa', () => {
    expect(validateMembership(null).ok).toBe(false);
    expect(validateMembership(undefined).ok).toBe(false);
  });
});

describe('sin reloj ni zona horaria', () => {
  it('da el mismo resultado con zonas horarias opuestas', () => {
    const before = process.env.TZ;
    process.env.TZ = 'Pacific/Kiritimati';
    const a = periodsOf(membership('2027-01-31'), '2027-03-31');
    process.env.TZ = 'America/Costa_Rica';
    const b = periodsOf(membership('2027-01-31'), '2027-03-31');
    process.env.TZ = before;
    expect(a).toEqual(b);
  });
});
