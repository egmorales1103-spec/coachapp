import { describe, expect, it } from 'vitest';
import {
  canBecomeFormerClient,
  canConfirmClosing,
  chargeCountLabel,
  closeButtonName,
  closedMessage,
  closedOnError,
  closedOnText,
  closingErrorView,
  closingRequest,
  generatedChargesHeading,
  isActiveMembership,
  keptChoices,
  owedDebt,
  remainingPosteriorDebt,
  voidCheckboxLabel,
} from '../src/renderer/src/memberships/membership-closing-view';
import type { Contact } from '../src/shared/contact';
import type {
  Charge,
  ClosingPreview,
  ContactCharge,
  ContactMembership,
  MembershipClosing,
} from '../src/shared/membership';
import type { ChargeStatus } from '../src/shared/rules/billing';
import type { IsoDate } from '../src/shared/rules/date';

const today = '2026-12-10' as IsoDate;

const charge = (id: number, status: ChargeStatus, amountCents: number): ContactCharge => ({
  id,
  membership_id: 1,
  period: '2027-01',
  due_on: '2027-01-15',
  amount_cents: amountCents,
  currency: 'CRC',
  created_on: '2026-12-04',
  paid_on: status === 'pagado' ? '2026-12-04' : null,
  voided_on: status === 'anulado' ? '2026-12-04' : null,
  status,
});

const charges = [
  charge(1, 'vencido', 2_500_050),
  charge(2, 'pendiente', 1_000_025),
  charge(3, 'pagado', 700_000),
  charge(4, 'anulado', 900_000),
];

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
const closed = { ...membership, id: 2, closed_on: '2026-12-01' };

const preview: ClosingPreview = {
  closedOn: today,
  generatedCharges: [],
  posteriorCharges: charges,
  debt: { chargeCount: 1, total: { amountCents: 2_500_000, currency: 'CRC' } },
  asksFormerClient: true,
};

const choices = { voidChargeIds: [], reason: '', becomeFormerClient: false };

describe('deuda', () => {
  it('suma en céntimos solo los pendientes y vencidos', () => {
    expect(owedDebt(charges, 'CRC')).toEqual({
      chargeCount: 2,
      total: { amountCents: 3_500_075, currency: 'CRC' },
    });
  });

  it('sin cobros por cobrar es cero', () => {
    expect(owedDebt([charge(3, 'pagado', 700_000)], 'CRC')).toEqual({
      chargeCount: 0,
      total: { amountCents: 0, currency: 'CRC' },
    });
  });

  it.each([
    [[], 2, 3_500_075],
    [[2], 1, 2_500_050],
    [[1, 2], 0, 0],
  ])('de los posteriores no cuenta los marcados %j', (ids, chargeCount, amountCents) => {
    expect(remainingPosteriorDebt(preview, ids)).toEqual({
      chargeCount,
      total: { amountCents, currency: 'CRC' },
    });
  });

  it('cuenta en singular y plural', () => {
    expect([0, 1, 2].map(chargeCountLabel)).toEqual(['0 cobros', '1 cobro', '2 cobros']);
  });
});

describe('botones según la membresía y la etapa', () => {
  it('solo una membresía activa se puede cerrar', () => {
    expect(isActiveMembership(membership)).toBe(true);
    expect(isActiveMembership(closed)).toBe(false);
    expect(closeButtonName('Mensual')).toBe('Cerrar membresía: Mensual');
    expect(closedOnText('2026-12-01')).toBe('Cerrada el 1 dic 2026');
  });

  it('ofrece ex cliente solo a un cliente sin membresías activas', () => {
    expect(canBecomeFormerClient('cliente', [closed])).toBe(true);
    expect(canBecomeFormerClient('cliente', [])).toBe(true);
    expect(canBecomeFormerClient('cliente', [closed, membership])).toBe(false);
    expect(canBecomeFormerClient('ex_cliente', [closed])).toBe(false);
    expect(canBecomeFormerClient('lead', [closed])).toBe(false);
  });
});

describe('formulario del cierre', () => {
  it('acepta hoy y fechas pasadas', () => {
    expect(closedOnError('2026-12-10', today)).toBeNull();
    expect(closedOnError('2026-01-01', today)).toBeNull();
  });

  it.each([
    ['', 'Elegí la fecha de cierre de la membresía.'],
    ['2026-12-11', 'La fecha de cierre no puede ser posterior a hoy.'],
    ['2026-02-30', 'La fecha no existe en el calendario.'],
  ])('rechaza «%s»', (closedOn, message) => {
    expect(closedOnError(closedOn, today)).toBe(message);
  });

  it('sin posteriores marcados no pide motivo', () => {
    expect(canConfirmClosing([], '')).toBe(true);
  });

  it.each(['', '   ', 'a'.repeat(201)])('con uno marcado rechaza el motivo «%s»', (reason) => {
    expect(canConfirmClosing([2], reason)).toBe(false);
  });

  it('con uno marcado acepta un motivo de hasta 200 caracteres', () => {
    expect(canConfirmClosing([2], 'a'.repeat(200))).toBe(true);
  });

  it('manda los posteriores de la vista previa y ningún motivo si no se anula nada', () => {
    expect(closingRequest(1, preview, { ...choices, reason: 'sobra' })).toEqual({
      membershipId: 1,
      closedOn: today,
      voidChargeIds: [],
      voidReason: null,
      becomeFormerClient: false,
      expectedPosteriorChargeIds: [1, 2, 3, 4],
    });
  });

  it('manda lo marcado con su motivo', () => {
    const request = closingRequest(1, preview, {
      voidChargeIds: [2],
      reason: 'Se va',
      becomeFormerClient: true,
    });

    expect(request).toMatchObject({
      voidChargeIds: [2],
      voidReason: 'Se va',
      becomeFormerClient: true,
    });
  });

  it('no pide ex cliente si la vista previa no lo ofrece', () => {
    const request = closingRequest(
      1,
      { ...preview, asksFormerClient: false },
      { ...choices, becomeFormerClient: true },
    );

    expect(request.becomeFormerClient).toBe(false);
  });
});

describe('lo que se conserva al recalcular con la misma fecha', () => {
  const marked = { voidChargeIds: [1, 2], reason: 'Se va', becomeFormerClient: true };

  it('conserva las marcas, el motivo y la casilla de ex cliente', () => {
    expect(keptChoices(marked, preview)).toEqual(marked);
  });

  it('quita lo que ya está pagado, anulado o dejó de ser posterior', () => {
    const choices = { ...marked, voidChargeIds: [1, 3, 4, 99] };

    expect(keptChoices(choices, preview)).toEqual({ ...marked, voidChargeIds: [1] });
  });

  it('quita la casilla de ex cliente si ya no se ofrece y no marca nada nuevo', () => {
    expect(keptChoices(marked, { ...preview, asksFormerClient: false }).becomeFormerClient).toBe(
      false,
    );
    expect(
      keptChoices({ ...marked, voidChargeIds: [], becomeFormerClient: false }, preview),
    ).toEqual({ voidChargeIds: [], reason: 'Se va', becomeFormerClient: false });
  });
});

describe('textos de la vista previa y del resultado', () => {
  it('anuncia los cobros que se generan', () => {
    expect([0, 1, 2].map(generatedChargesHeading)).toEqual([
      'Al confirmar no se genera ningún cobro hasta el cierre.',
      'Al confirmar se genera 1 cobro hasta el cierre:',
      'Al confirmar se generan 2 cobros hasta el cierre:',
    ]);
    expect(voidCheckboxLabel('2027-01')).toBe('Anular Enero 2027');
  });

  const closing = (stage: Contact['stage'], generated: number, voided: number) =>
    ({
      contact: { stage },
      generatedCharges: Array.from({ length: generated }, () => ({}) as Charge),
      voidedCharges: Array.from({ length: voided }, () => ({}) as ContactCharge),
    }) as unknown as MembershipClosing;

  it('resume lo que hizo el cierre', () => {
    expect(closedMessage(closing('cliente', 0, 0))).toEqual({
      title: 'Membresía cerrada.',
      detail: null,
    });
    expect(closedMessage(closing('ex_cliente', 1, 2)).detail).toBe(
      'Cobros generados: 1. Cobros anulados: 2. Ahora es ex cliente.',
    );
  });
});

describe('errores del canal de cierre', () => {
  const view = (code: string) => closingErrorView([{ code, message: 'Mensaje' }], 'Respaldo');

  it.each([
    'closed-on-required',
    'closed-on-future',
    'date-format',
    'date-invalid',
    'date-out-of-range',
  ])('%s va en la fecha', (code) => {
    expect(view(code)).toMatchObject({ dateMessage: 'Mensaje', generalMessage: null });
  });

  it.each(['reason-required', 'reason-invalid', 'reason-too-long'])(
    '%s va en el motivo',
    (code) => {
      expect(view(code)).toMatchObject({ reasonMessage: 'Mensaje', generalMessage: null });
    },
  );

  it.each(['posterior-charges-changed', 'void-charge-not-allowed', 'former-client-not-allowed'])(
    '%s pide de nuevo la vista previa',
    (code) => {
      expect(view(code)).toMatchObject({ generalMessage: 'Mensaje', isPreviewOutdated: true });
    },
  );

  it.each([
    'membership-already-closed',
    'membership-not-found',
    'membership-id-invalid',
    'void-charge-ids-invalid',
    'expected-posterior-invalid',
    'become-former-client-invalid',
    'closing-failed',
    'closing-preview-failed',
    'today-invalid',
  ])('%s se muestra como aviso general', (code) => {
    expect(view(code)).toMatchObject({ generalMessage: 'Mensaje', isPreviewOutdated: false });
  });

  it('sin errores usa el mensaje de respaldo', () => {
    expect(closingErrorView([], 'Respaldo').generalMessage).toBe('Respaldo');
  });
});
