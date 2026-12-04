import { describe, expect, it } from 'vitest';
import {
  CHARGE_TABLE_HEADERS,
  chargeStatusView,
  chargesTableLabel,
  formatDayOfMonth,
  formatDueOn,
  formatPeriod,
  formatStartOn,
  isMembershipsSectionVisible,
  MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE,
  MEMBERSHIPS_SECTION_TITLE,
  membershipPrice,
  membershipsLoadFailureMessage,
  NO_CHARGES_YET_LABEL,
  NO_MEMBERSHIPS_LABEL,
} from '../src/renderer/src/memberships/memberships-view';
import { formatMoney } from '../src/renderer/src/money/money-format';
import type { ContactStage } from '../src/shared/contact';
import type { ContactMembership } from '../src/shared/membership';

const NBSP = ' ';

const anaMembership: ContactMembership = {
  id: 1,
  contact_id: 1,
  plan_id: 1,
  plan_name: 'Mensual',
  start_on: '2026-09-15',
  day_of_month: 15,
  price_cents: 2_500_000,
  currency: 'CRC',
  created_on: '2026-12-04',
  charges: [],
};

describe('textos de la sección', () => {
  it('usa los textos de la ficha', () => {
    expect(MEMBERSHIPS_SECTION_TITLE).toBe('Membresías y cobros');
    expect(NO_MEMBERSHIPS_LABEL).toBe('Sin membresías');
    expect(NO_CHARGES_YET_LABEL).toBe(
      'Todavía no tiene cobros. El primero se genera 7 días antes de su fecha límite.',
    );
    expect(CHARGE_TABLE_HEADERS).toEqual(['Mes', 'Fecha límite', 'Monto', 'Estado']);
  });

  it('resume la membresía de Ana como pide la ficha', () => {
    expect(`${formatMoney(membershipPrice(anaMembership))} al mes`).toBe(`₡25${NBSP}000 al mes`);
    expect(formatStartOn('2026-11-15')).toBe('Desde 15 nov 2026');
    expect(formatDayOfMonth(anaMembership.day_of_month)).toBe('Vence el día 15');
    expect(chargesTableLabel('Mensual')).toBe('Cobros de Mensual');
  });
});

describe('formatPeriod', () => {
  it.each([
    ['2026-01', 'Enero 2026'],
    ['2026-09', 'Septiembre 2026'],
    ['2026-11', 'Noviembre 2026'],
    ['2026-12', 'Diciembre 2026'],
  ])('%s se lee %s', (period, expected) => {
    expect(formatPeriod(period)).toBe(expected);
  });

  it('un periodo que no es un mes se muestra tal cual', () => {
    expect(formatPeriod('2026-13')).toBe('2026-13');
  });
});

describe('formatDueOn', () => {
  it('usa la fecha corta de la guía', () => {
    expect(formatDueOn('2026-11-15', '2026-12-04')).toBe('15 nov 2026');
  });

  it('escribe «Hoy» cuando la fecha límite es hoy', () => {
    expect(formatDueOn('2026-12-04', '2026-12-04')).toBe('Hoy');
  });
});

describe('chargeStatusView', () => {
  it.each([
    ['pendiente', { label: 'Pendiente', icon: 'clock-3', tone: 'info' }],
    ['vencido', { label: 'Vencido', icon: 'circle-alert', tone: 'danger' }],
    ['pagado', { label: 'Pagado', icon: 'circle-check', tone: 'success' }],
    ['anulado', { label: 'Anulado', icon: 'circle-slash', tone: 'neutral' }],
  ] as const)('%s lleva texto, ícono y tono de la guía', (status, expected) => {
    expect(chargeStatusView(status)).toEqual(expected);
  });
});

describe('isMembershipsSectionVisible', () => {
  const neverClient: ContactStage[] = ['lead', 'contactado', 'negociando', 'perdido'];

  it.each(neverClient)('se oculta para %s sin membresías', (stage) => {
    expect(isMembershipsSectionVisible(stage, { status: 'loaded', membershipCount: 0 })).toBe(
      false,
    );
  });

  it.each(neverClient)('no parpadea para %s mientras carga', (stage) => {
    expect(isMembershipsSectionVisible(stage, { status: 'loading' })).toBe(false);
  });

  it.each(['contactado', 'negociando'] as const)(
    'se muestra para un ex cliente que reingresó como %s y tiene membresías',
    (stage) => {
      expect(isMembershipsSectionVisible(stage, { status: 'loaded', membershipCount: 1 })).toBe(
        true,
      );
    },
  );

  it.each(['cliente', 'ex_cliente'] as const)(
    'se muestra para %s aunque no tenga membresías («Sin membresías») y mientras carga',
    (stage) => {
      expect(isMembershipsSectionVisible(stage, { status: 'loaded', membershipCount: 0 })).toBe(
        true,
      );
      expect(isMembershipsSectionVisible(stage, { status: 'loading' })).toBe(true);
    },
  );

  it('muestra el error de lectura en cualquier etapa', () => {
    expect(isMembershipsSectionVisible('lead', { status: 'failed' })).toBe(true);
  });
});

describe('membershipsLoadFailureMessage', () => {
  it('usa el mensaje del canal', () => {
    expect(
      membershipsLoadFailureMessage([
        { code: 'memberships-load-failed', message: 'No se pudieron cargar.' },
      ]),
    ).toBe('No se pudieron cargar.');
  });

  it('sin errores usa el mensaje genérico', () => {
    expect(membershipsLoadFailureMessage([])).toBe(MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE);
  });
});
