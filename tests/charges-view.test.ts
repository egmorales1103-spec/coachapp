import { describe, expect, it } from 'vitest';
import {
  CHARGE_FILTER_OPTIONS,
  chargesLoadFailureMessage,
  chargesSummaryLabel,
  DEFAULT_CHARGE_FILTER,
  emptyChargesView,
  paidOnLabel,
} from '../src/renderer/src/charges/charges-view';

describe('filtros y resumen', () => {
  it('el filtro por defecto es por cobrar y es el primero', () => {
    expect(DEFAULT_CHARGE_FILTER).toBe('por-cobrar');
    expect(CHARGE_FILTER_OPTIONS[0]).toEqual({ value: 'por-cobrar', label: 'Por cobrar' });
    expect(CHARGE_FILTER_OPTIONS.map(({ value }) => value)).toEqual([
      'por-cobrar',
      'vencido',
      'pagado',
      'anulado',
      'todos',
    ]);
  });

  it('formatea la cantidad y el total que devuelve el canal', () => {
    expect(chargesSummaryLabel(3, 7_500_050, 'CRC').replace(/\s/g, ' ')).toBe(
      '3 cobros · ₡75 000,50',
    );
    expect(chargesSummaryLabel(1, 2_500_000, 'CRC').replace(/\s/g, ' ')).toBe('1 cobro · ₡25 000');
  });

  it('sin cobros no muestra un total de cero', () => {
    expect(chargesSummaryLabel(0, 0, 'CRC')).toBe('Sin cobros');
  });

  it('cada filtro tiene su estado vacío', () => {
    expect(emptyChargesView('por-cobrar').title).toBe('No hay cobros por cobrar');
    for (const { value } of CHARGE_FILTER_OPTIONS) {
      expect(emptyChargesView(value).title).not.toBe('');
      expect(emptyChargesView(value).description).not.toBe('');
    }
  });

  it('muestra la fecha de pago de un cobro pagado', () => {
    expect(paidOnLabel('2026-12-01')).toBe(`Pagado el 1 dic 2026`);
  });
});

describe('error de carga', () => {
  it('el error de carga usa el mensaje del canal o uno claro', () => {
    expect(chargesLoadFailureMessage([{ code: 'x', message: 'Mensaje del canal.' }])).toBe(
      'Mensaje del canal.',
    );
    expect(chargesLoadFailureMessage([])).toContain('No se pudieron cargar los cobros');
  });
});
