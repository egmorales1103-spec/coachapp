import { describe, expect, it } from 'vitest';
import {
  type ChargeState,
  checkVoidOperation,
  type IsoDate,
  VOID_REASON_MAX_LENGTH,
  type VoidOperation,
  validateVoidReason,
} from '../src/shared/rules';

const TODAY = '2026-12-08' as IsoDate;

const errorCodesOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? [] : (result.errors ?? []).map((error) => error.code);

describe('validateVoidReason', () => {
  it('limpia los espacios e invisibles de los bordes y guarda el resto igual', () => {
    expect(validateVoidReason('  ​ Se cobró dos veces \n')).toEqual({
      ok: true,
      value: 'Se cobró dos veces',
    });
  });

  it.each([
    ['faltante', undefined],
    ['null', null],
    ['vacío', ''],
    ['con solo espacios', '    '],
    ['con solo invisibles', '​‍﻿⁠'],
    ['con solo relleno de Hangul y Braille', 'ㅤ⠀ﾠ'],
    ['con solo caracteres nulos', '\u0000\u0000'],
  ])('un motivo %s da reason-required', (_label, reason) => {
    expect(errorCodesOf(validateVoidReason(reason))).toEqual(['reason-required']);
  });

  it.each([
    ['número', 5],
    ['objeto', { text: 'error' }],
    ['lista', ['error']],
  ])('un motivo que no es texto (%s) da reason-invalid', (_label, reason) => {
    expect(errorCodesOf(validateVoidReason(reason))).toEqual(['reason-invalid']);
  });

  it('un motivo con un carácter nulo adentro da reason-invalid', () => {
    expect(errorCodesOf(validateVoidReason('error\u0000de digitación'))).toEqual([
      'reason-invalid',
    ]);
  });

  it('cuenta caracteres Unicode, no unidades UTF-16', () => {
    const emojis = '💪'.repeat(VOID_REASON_MAX_LENGTH);
    expect(emojis.length).toBe(VOID_REASON_MAX_LENGTH * 2);
    expect(validateVoidReason(emojis)).toEqual({ ok: true, value: emojis });
    expect(errorCodesOf(validateVoidReason(`${emojis}a`))).toEqual(['reason-too-long']);
  });

  it('acepta 200 caracteres con tildes y eñes y rechaza 201', () => {
    const accented = 'ñáéíóú'.repeat(40).slice(0, VOID_REASON_MAX_LENGTH);
    expect(validateVoidReason(accented).ok).toBe(true);
    expect(errorCodesOf(validateVoidReason(`${accented}ü`))).toEqual(['reason-too-long']);
  });

  it('el largo se mide después de limpiar los bordes', () => {
    const reason = 'a'.repeat(VOID_REASON_MAX_LENGTH);
    expect(validateVoidReason(`   ${reason}   `)).toEqual({ ok: true, value: reason });
  });

  it('un texto enorme se rechaza por largo', () => {
    expect(errorCodesOf(validateVoidReason('x'.repeat(1_000_000)))).toEqual(['reason-too-long']);
  });
});

const PENDING: ChargeState = { dueDate: '2026-12-10' as IsoDate, paidOn: null, voided: false };
const OVERDUE: ChargeState = { dueDate: '2026-12-01' as IsoDate, paidOn: null, voided: false };
const PAID: ChargeState = { ...PENDING, paidOn: TODAY };
const VOIDED: ChargeState = { ...PENDING, voided: true };

describe('checkVoidOperation: máquina de estados', () => {
  it.each<[string, ChargeState, VoidOperation, string]>([
    ['pendiente', PENDING, 'void-payment', 'charge-not-paid'],
    ['vencido', OVERDUE, 'void-payment', 'charge-not-paid'],
    ['pendiente', PENDING, 'undo-void', 'charge-not-voided'],
    ['vencido', OVERDUE, 'undo-void', 'charge-not-voided'],
    ['pagado', PAID, 'void-charge', 'charge-paid'],
    ['pagado', PAID, 'undo-void', 'charge-not-voided'],
    ['anulado', VOIDED, 'void-payment', 'charge-not-paid'],
    ['anulado', VOIDED, 'void-charge', 'charge-already-voided'],
  ])('un cobro %s rechaza %s con %s', (_label, charge, operation, code) => {
    expect(errorCodesOf(checkVoidOperation(operation, charge, TODAY))).toEqual([code]);
  });

  it.each<[string, ChargeState, VoidOperation]>([
    ['pendiente', PENDING, 'void-charge'],
    ['vencido', OVERDUE, 'void-charge'],
    ['pagado', PAID, 'void-payment'],
    ['anulado', VOIDED, 'undo-void'],
  ])('un cobro %s permite %s', (_label, charge, operation) => {
    expect(checkVoidOperation(operation, charge, TODAY).ok).toBe(true);
  });

  it('un cobro pagado y anulado a la vez se rechaza en las tres operaciones', () => {
    const broken: ChargeState = { ...PAID, voided: true };
    for (const operation of ['void-payment', 'void-charge', 'undo-void'] as const) {
      expect(errorCodesOf(checkVoidOperation(operation, broken, TODAY))).toEqual([
        'charge-inconsistent',
      ]);
    }
  });
});
