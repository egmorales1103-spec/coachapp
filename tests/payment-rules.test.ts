import { describe, expect, it } from 'vitest';
import {
  type ChargeState,
  type IsoDate,
  validatePaidOn,
  validatePayment,
} from '../src/shared/rules';

const TODAY = '2026-12-08' as IsoDate;
const DUE = '2026-12-15' as IsoDate;

const pending: ChargeState = { dueDate: DUE, paidOn: null, voided: false };
const overdue: ChargeState = { dueDate: '2026-11-15' as IsoDate, paidOn: null, voided: false };
const paid: ChargeState = { dueDate: DUE, paidOn: '2026-12-01' as IsoDate, voided: false };
const voided: ChargeState = { dueDate: DUE, paidOn: null, voided: true };

const codesOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? [] : (result.errors ?? []).map((error) => error.code);

describe('validatePaidOn', () => {
  it('acepta hoy', () => {
    expect(validatePaidOn(TODAY, TODAY)).toEqual({ ok: true, value: TODAY });
  });

  it('acepta una fecha pasada, aunque sea de hace años', () => {
    expect(validatePaidOn('2000-01-01', TODAY)).toEqual({ ok: true, value: '2000-01-01' });
  });

  it.each([
    ['faltante', undefined],
    ['null', null],
    ['vacía', ''],
    ['con solo espacios', '   '],
    ['con solo tabulador y salto de línea', '\t\n'],
    ['con solo espacio sin corte', ' '],
    ['con solo caracteres invisibles', '​⠀﻿'],
  ])('rechaza la fecha %s con paid-on-required', (_label, raw) => {
    expect(codesOf(validatePaidOn(raw, TODAY))).toEqual(['paid-on-required']);
  });

  it.each([
    ['con formato malo', '08/12/2026', 'date-format'],
    ['con hora', '2026-12-08T10:00', 'date-format'],
    ['numérica', 20261208, 'date-format'],
    ['con espacio adelante', ' 2026-12-08', 'date-format'],
    ['con espacio atrás', '2026-12-08 ', 'date-format'],
    ['con invisible adelante', '​2026-12-08', 'date-format'],
    ['inexistente', '2026-02-30', 'date-invalid'],
    ['anterior a 2000', '1999-12-31', 'date-out-of-range'],
  ])('rechaza la fecha %s', (_label, raw, code) => {
    expect(codesOf(validatePaidOn(raw, TODAY))).toEqual([code]);
  });

  it('rechaza mañana con paid-on-future', () => {
    expect(validatePaidOn('2026-12-09', TODAY)).toEqual({
      ok: false,
      errors: [
        { code: 'paid-on-future', message: 'La fecha de pago no puede ser posterior a hoy.' },
      ],
    });
  });

  it('justo después de medianoche, el día que empieza ya es hoy y el siguiente es futuro', () => {
    const justAfterMidnight = '2027-01-01' as IsoDate;
    expect(validatePaidOn('2027-01-01', justAfterMidnight).ok).toBe(true);
    expect(codesOf(validatePaidOn('2027-01-02', justAfterMidnight))).toEqual(['paid-on-future']);
  });
});

describe('validatePayment', () => {
  it('acepta pagar un cobro pendiente antes de su fecha límite', () => {
    expect(validatePayment(pending, TODAY, TODAY)).toEqual({ ok: true, value: TODAY });
  });

  it('acepta pagar un cobro vencido con una fecha de hace una semana', () => {
    expect(validatePayment(overdue, '2026-12-01', TODAY)).toEqual({
      ok: true,
      value: '2026-12-01',
    });
  });

  it('rechaza un cobro ya pagado', () => {
    expect(validatePayment(paid, TODAY, TODAY)).toEqual({
      ok: false,
      errors: [
        {
          code: 'charge-already-paid',
          message: 'Este cobro ya está pagado. No se registró otro pago.',
        },
      ],
    });
  });

  it('rechaza un cobro anulado y dice que primero hay que deshacer la anulación', () => {
    const result = validatePayment(voided, TODAY, TODAY);
    expect(codesOf(result)).toEqual(['charge-voided']);
    expect(result.ok ? '' : result.errors[0]?.message).toContain('deshacer la anulación');
  });

  it('rechaza un cobro pagado y anulado a la vez', () => {
    expect(codesOf(validatePayment({ ...paid, voided: true }, TODAY, TODAY))).toEqual([
      'charge-inconsistent',
    ]);
  });

  it('valida la fecha antes que el estado del cobro', () => {
    expect(codesOf(validatePayment(paid, '2026-12-09', TODAY))).toEqual(['paid-on-future']);
  });
});

describe('validatePaidOn con textos largos', () => {
  it('160 000 espacios en el medio responde rápido con date-format', () => {
    const startedAt = performance.now();
    const result = validatePaidOn(`2${' '.repeat(160_000)}2`, TODAY);
    expect(performance.now() - startedAt).toBeLessThan(100);
    expect(codesOf(result)).toEqual(['date-format']);
  });

  it('un texto en blanco largo va a date-format y uno corto sigue siendo paid-on-required', () => {
    expect(codesOf(validatePaidOn(' '.repeat(160_000), TODAY))).toEqual(['date-format']);
    expect(codesOf(validatePaidOn(' '.repeat(100), TODAY))).toEqual(['paid-on-required']);
  });
});
