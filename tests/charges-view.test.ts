import { describe, expect, it } from 'vitest';
import {
  ACTION_UNEXPECTED_ERROR_VIEW,
  actionErrorView,
  actionView,
  CHARGE_FILTER_OPTIONS,
  chargeActionsFor,
  chargesLoadFailureMessage,
  chargesSummaryLabel,
  DEFAULT_CHARGE_FILTER,
  emptyChargesView,
  isActionAvailable,
  paidOnError,
  paidOnLabel,
  reasonCounterLabel,
  reasonError,
} from '../src/renderer/src/charges/charges-view';
import type { ListedCharge } from '../src/shared/charge-list';

function chargeWithStatus(status: ListedCharge['status']): ListedCharge {
  return {
    id: 1,
    membership_id: 1,
    period: '2026-12',
    due_on: '2026-12-15',
    amount_cents: 2_500_000,
    currency: 'CRC',
    created_on: '2026-12-08',
    paid_on: null,
    voided_on: null,
    status,
    contact_id: 1,
    contact_name: 'Contacto de prueba',
    plan_name: 'Plan de prueba',
    membership_closed_on: null,
  };
}

describe('acciones por estado', () => {
  it('pendiente y vencido permiten registrar pago y anular el cobro', () => {
    expect(chargeActionsFor('pendiente')).toEqual(['pay', 'void']);
    expect(chargeActionsFor('vencido')).toEqual(['pay', 'void']);
  });

  it('pagado solo permite anular el pago', () => {
    expect(chargeActionsFor('pagado')).toEqual(['voidPayment']);
  });

  it('anulado solo permite deshacer la anulación', () => {
    expect(chargeActionsFor('anulado')).toEqual(['undoVoid']);
  });

  it('una acción deja de estar disponible cuando el cobro cambió de estado', () => {
    expect(isActionAvailable(chargeWithStatus('pendiente'), 'pay')).toBe(true);
    expect(isActionAvailable(chargeWithStatus('pagado'), 'pay')).toBe(false);
    expect(isActionAvailable(undefined, 'pay')).toBe(false);
  });
});

describe('textos de los botones', () => {
  it('el botón de confirmar dice qué pasa', () => {
    expect(actionView('voidPayment').confirmLabel).toBe('Anular el pago');
    expect(actionView('void').confirmLabel).toBe('Anular el cobro');
    expect(actionView('undoVoid').confirmLabel).toBe('Deshacer la anulación');
    expect(actionView('pay').confirmLabel).toBe('Registrar el pago');
  });

  it('el botón de la fila usa el nombre de la acción de la ficha', () => {
    expect(actionView('pay').rowLabel).toBe('Registrar pago');
    expect(actionView('void').rowLabel).toBe('Anular cobro');
    expect(actionView('voidPayment').rowLabel).toBe('Anular pago');
    expect(actionView('undoVoid').rowLabel).toBe('Deshacer anulación');
  });

  it('solo las acciones que anulan o deshacen piden motivo', () => {
    expect(actionView('pay').needsReason).toBe(false);
    expect(actionView('void').needsReason).toBe(true);
    expect(actionView('voidPayment').needsReason).toBe(true);
    expect(actionView('undoVoid').needsReason).toBe(true);
  });
});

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

describe('fecha de pago', () => {
  it('acepta hoy y días pasados', () => {
    expect(paidOnError('2026-12-09', '2026-12-09')).toBeNull();
    expect(paidOnError('2026-11-30', '2026-12-09')).toBeNull();
  });

  it('rechaza una fecha futura', () => {
    expect(paidOnError('2026-12-10', '2026-12-09')).toBe(
      'La fecha de pago no puede ser posterior a hoy.',
    );
  });

  it('rechaza una fecha vacía', () => {
    expect(paidOnError('', '2026-12-09')).toBe('Elegí la fecha en que se recibió el pago.');
  });
});

describe('motivo', () => {
  it('rechaza un motivo vacío o de solo espacios', () => {
    expect(reasonError('')).toBe('Escribí el motivo.');
    expect(reasonError('    ')).toBe('Escribí el motivo.');
  });

  it('acepta hasta 200 caracteres y rechaza 201', () => {
    expect(reasonError('a'.repeat(200))).toBeNull();
    expect(reasonError('a'.repeat(201))).toBe('El motivo no puede tener más de 200 caracteres.');
  });

  it('cuenta caracteres y no unidades de texto', () => {
    expect(reasonError('😀'.repeat(200))).toBeNull();
  });

  it('el contador ignora los espacios de los bordes', () => {
    expect(reasonCounterLabel('')).toBe('0 de 200 caracteres');
    expect(reasonCounterLabel('  error de monto  ')).toBe('14 de 200 caracteres');
  });
});

describe('errores de los canales', () => {
  it('lleva los errores de fecha y de motivo a su campo', () => {
    expect(actionErrorView([{ code: 'paid-on-future', message: 'Fecha mala.' }])).toEqual({
      paidOnMessage: 'Fecha mala.',
      reasonMessage: null,
      generalMessage: null,
    });
    expect(actionErrorView([{ code: 'reason-too-long', message: 'Muy largo.' }])).toEqual({
      paidOnMessage: null,
      reasonMessage: 'Muy largo.',
      generalMessage: null,
    });
    expect(actionErrorView([{ code: 'reason-invalid', message: 'Raro.' }]).reasonMessage).toBe(
      'Raro.',
    );
  });

  it('muestra como general el resto de los errores', () => {
    expect(actionErrorView([{ code: 'charge-already-paid', message: 'Ya está pagado.' }])).toEqual({
      paidOnMessage: null,
      reasonMessage: null,
      generalMessage: 'Ya está pagado.',
    });
    expect(actionErrorView([{ code: 'charge-voided', message: 'Anulado.' }]).generalMessage).toBe(
      'Anulado.',
    );
  });

  it('un fallo inesperado muestra un mensaje general en español', () => {
    expect(ACTION_UNEXPECTED_ERROR_VIEW.generalMessage).toContain('No se pudo');
  });

  it('el error de carga usa el mensaje del canal o uno claro', () => {
    expect(chargesLoadFailureMessage([{ code: 'x', message: 'Mensaje del canal.' }])).toBe(
      'Mensaje del canal.',
    );
    expect(chargesLoadFailureMessage([])).toContain('No se pudieron cargar los cobros');
  });
});
