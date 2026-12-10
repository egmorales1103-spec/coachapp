import { describe, expect, it } from 'vitest';
import {
  BORN_STATUS_LABELS,
  bornStatus,
  CURRENT_DAY_MESSAGE,
  canChangeDay,
  changeDayButtonName,
  createdChargesHeading,
  currentDayMessage,
  DAY_CHANGE_UNEXPECTED_MESSAGE,
  DAY_FORMAT_MESSAGE,
  dayChangedMessage,
  dayChangeErrorView,
  dayComparisonLabel,
  isChangeDayBlocked,
  readDayInput,
} from '../src/renderer/src/memberships/membership-day-view';
import type { Charge, ContactMembership, DayChange, Membership } from '../src/shared/membership';
import type { IsoDate, Period } from '../src/shared/rules/date';

const membership: ContactMembership = {
  id: 1,
  contact_id: 1,
  plan_id: 1,
  plan_name: 'Mensual',
  start_on: '2026-09-15',
  day_of_month: 15,
  price_cents: 2_500_000,
  currency: 'CRC',
  created_on: '2026-12-04',
  closed_on: null,
  charges: [],
};

describe('botón de cambiar día', () => {
  it('se muestra solo en membresías activas', () => {
    expect(canChangeDay(membership)).toBe(true);
    expect(canChangeDay({ ...membership, closed_on: '2026-12-01' })).toBe(false);
  });

  it('nombra el plan para distinguir una membresía de otra', () => {
    expect(changeDayButtonName('Mensual')).toBe('Cambiar día: Mensual');
  });
});

describe('readDayInput', () => {
  it.each([
    ['5', 5],
    [' 1 ', 1],
    ['05', 5],
    ['31', 31],
  ])('acepta «%s»', (text, day) => {
    expect(readDayInput(text)).toEqual({ day, error: null });
  });

  it.each(['', '   ', '0', '32', '-1', '5.5', '5,5', '1e1', '0x5', 'cinco'])(
    'rechaza «%s»',
    (text) => {
      expect(readDayInput(text)).toEqual({ day: null, error: DAY_FORMAT_MESSAGE });
    },
  );
});

describe('día actual según la vista previa', () => {
  const preview = (currentDay: number, newDay: number) => ({
    currentDay,
    newDay,
    nextDueDate: '2027-01-15' as IsoDate,
    createdCharges: [],
    chargeCount: 0,
    warning: null,
  });

  it('explica por qué no se puede confirmar el día que ya está guardado', () => {
    expect(CURRENT_DAY_MESSAGE).toBe('Es el día actual');
    expect(currentDayMessage(preview(28, 28))).toBe(CURRENT_DAY_MESSAGE);
  });

  it('deja confirmar un día distinto del guardado, aunque la tarjeta muestre otro', () => {
    expect(currentDayMessage(preview(28, 15))).toBeNull();
  });
});

describe('un guardado en curso', () => {
  it.each([
    [null, 1, false],
    [1, 1, false],
    [1, 2, true],
  ])('con guardado en %s, la membresía %i queda bloqueada: %s', (savingId, id, blocked) => {
    expect(isChangeDayBlocked(savingId, id)).toBe(blocked);
  });
});

describe('textos de la vista previa', () => {
  it('compara el día actual con el nuevo', () => {
    expect(dayComparisonLabel(15, 5)).toBe('Día actual: 15. Día nuevo: 5.');
  });

  it('anuncia cuántos cobros se crean al confirmar', () => {
    expect(createdChargesHeading(0)).toBe('Al confirmar no se crea ningún cobro.');
    expect(createdChargesHeading(1)).toBe('Al confirmar se crea 1 cobro:');
    expect(createdChargesHeading(2)).toBe('Al confirmar se crean 2 cobros:');
  });

  it.each([
    ['2026-12-09', 'vencido', 'Nace vencido'],
    ['2026-12-10', 'pendiente', 'Nace pendiente'],
    ['2026-12-15', 'pendiente', 'Nace pendiente'],
  ] as const)('un cobro con fecha límite %s nace %s', (dueDate, status, label) => {
    const charge = {
      period: '2026-12' as Period,
      dueDate: dueDate as IsoDate,
      amount: { amountCents: 2_500_000, currency: 'CRC' as const },
    };
    expect(bornStatus(charge, '2026-12-10' as IsoDate)).toBe(status);
    expect(BORN_STATUS_LABELS[status]).toBe(label);
  });
});

describe('dayChangedMessage', () => {
  const { plan_name: _planName, charges: _charges, ...saved } = membership;
  const change = (createdCount: number): DayChange => ({
    membership: { ...saved, day_of_month: 5 } satisfies Membership,
    generatedCharges: Array.from({ length: createdCount }, () => ({}) as Charge),
    warning: null,
  });

  it.each([
    [0, null],
    [1, 'Se creó 1 cobro nuevo.'],
    [2, 'Se crearon 2 cobros nuevos.'],
  ])('con %i cobros nuevos', (createdCount, detail) => {
    expect(dayChangedMessage(change(createdCount))).toEqual({
      title: 'Ahora vence el día 5.',
      detail,
    });
  });
});

describe('dayChangeErrorView', () => {
  const view = (code: string) =>
    dayChangeErrorView([{ code, message: `mensaje ${code}` }], DAY_CHANGE_UNEXPECTED_MESSAGE);

  it('pone el día inválido junto al campo', () => {
    expect(view('day-invalid')).toEqual({
      dayMessage: 'mensaje day-invalid',
      generalMessage: null,
      isPreviewOutdated: false,
    });
  });

  it('marca la vista previa como vieja si cambió la cantidad de cobros', () => {
    expect(view('charge-count-changed')).toEqual({
      dayMessage: null,
      generalMessage: 'mensaje charge-count-changed',
      isPreviewOutdated: true,
    });
  });

  it.each([
    'membership-id-invalid',
    'membership-not-found',
    'membership-closed',
    'last-seen-invalid',
    'expected-charge-count-invalid',
    'day-change-failed',
    'day-change-preview-failed',
    'today-invalid',
  ])('muestra el mensaje del canal para %s', (code) => {
    expect(view(code)).toEqual({
      dayMessage: null,
      generalMessage: `mensaje ${code}`,
      isPreviewOutdated: false,
    });
  });

  it('sin errores del canal usa el mensaje de respaldo', () => {
    expect(dayChangeErrorView([], DAY_CHANGE_UNEXPECTED_MESSAGE).generalMessage).toBe(
      DAY_CHANGE_UNEXPECTED_MESSAGE,
    );
  });
});
