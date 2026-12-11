import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_FAILED_LABEL,
  DASHBOARD_UNEXPECTED_MESSAGE,
  type DashboardCard,
  dashboardCards,
  dataDateLabel,
  loadDashboard,
} from '../src/renderer/src/dashboard/dashboard-view';
import { formatMoney } from '../src/renderer/src/money/money-format';
import type { Dashboard } from '../src/shared/dashboard';
import { fail, ok } from '../src/shared/result';
import type { IsoDate, Period } from '../src/shared/rules/date';

function dashboardWith(changes: Partial<Dashboard> = {}): Dashboard {
  return {
    today: '2026-12-07' as IsoDate,
    month: '2026-12' as Period,
    income: { count: 1, totalCents: 2_500_000, currency: 'CRC' },
    receivable: { count: 21, totalCents: 58_500_000, currency: 'CRC' },
    overdue: { count: 19, totalCents: 52_000_000, currency: 'CRC' },
    newLeads: { count: 1 },
    overdueFollowUps: { count: 1 },
    contactCount: 12,
    ...changes,
  };
}

const figureText = ({ figure }: DashboardCard): string =>
  figure.kind === 'money' ? formatMoney(figure.money) : String(figure.count);

const noAmount = { count: 0, totalCents: 0, currency: 'CRC' } as const;

describe('tarjetas del resumen', () => {
  it('muestra los cinco datos en orden, con su título, cifra y detalle', () => {
    const cards = dashboardCards(dashboardWith());

    expect(cards.map((card) => [card.title, figureText(card), card.details])).toEqual([
      [
        'Ingresos de diciembre',
        formatMoney({ amountCents: 2_500_000, currency: 'CRC' }),
        ['1 pago'],
      ],
      [
        'Por cobrar',
        formatMoney({ amountCents: 58_500_000, currency: 'CRC' }),
        ['21 cobros', 'incluye vencidos'],
      ],
      ['Vencido', formatMoney({ amountCents: 52_000_000, currency: 'CRC' }), ['19 cobros']],
      ['Leads nuevos de diciembre', '1', []],
      ['Seguimientos atrasados', '1', []],
    ]);
  });

  it('usa singular con uno y plural con cero o varios', () => {
    const single = dashboardCards(
      dashboardWith({
        receivable: { count: 1, totalCents: 100, currency: 'CRC' },
        overdue: { count: 1, totalCents: 100, currency: 'CRC' },
      }),
    );
    const several = dashboardCards(
      dashboardWith({ income: { count: 3, totalCents: 300, currency: 'CRC' } }),
    );

    expect(single[1]?.details[0]).toBe('1 cobro');
    expect(single[2]?.details).toEqual(['1 cobro']);
    expect(several[0]?.details).toEqual(['3 pagos']);
  });

  it('con contactos y sin cobros muestra ceros', () => {
    const cards = dashboardCards(
      dashboardWith({
        income: noAmount,
        receivable: noAmount,
        overdue: noAmount,
        newLeads: { count: 0 },
        overdueFollowUps: { count: 0 },
      }),
    );
    const zeroColones = formatMoney({ amountCents: 0, currency: 'CRC' });

    expect(cards.map(figureText)).toEqual([zeroColones, zeroColones, zeroColones, '0', '0']);
    expect(cards[0]?.details).toEqual(['0 pagos']);
  });

  it('toma el mes en palabras de la fecha de los datos', () => {
    const titleOn = (today: string) =>
      dashboardCards(dashboardWith({ today: today as IsoDate }))[0]?.title;

    expect(titleOn('2027-01-31')).toBe('Ingresos de enero');
    expect(titleOn('2027-02-01')).toBe('Ingresos de febrero');
  });

  it('escribe la fecha completa sin correrse de día', () => {
    expect(dataDateLabel('2026-12-07' as IsoDate)).toBe('Datos al 7 de diciembre de 2026');
    expect(dataDateLabel('2027-01-01' as IsoDate)).toBe('Datos al 1 de enero de 2027');
  });
});

describe('estado de la lectura del resumen', () => {
  it('con contactos queda listo con los datos del canal', async () => {
    const dashboard = dashboardWith();

    await expect(loadDashboard(async () => ok(dashboard))).resolves.toEqual({
      status: 'ready',
      dashboard,
    });
  });

  it('sin ningún contacto queda vacío', async () => {
    const dashboard = dashboardWith({ contactCount: 0 });

    await expect(loadDashboard(async () => ok(dashboard))).resolves.toEqual({ status: 'empty' });
  });

  it('con error del canal conserva su mensaje y ningún dato', async () => {
    const load = await loadDashboard(async () =>
      fail('dashboard-load-failed', 'No se pudo leer el resumen.'),
    );

    expect(load).toEqual({ status: 'failed', message: 'No se pudo leer el resumen.' });
  });

  it('el subtítulo del estado de error dice que no se pudo cargar', () => {
    expect(DASHBOARD_FAILED_LABEL).toBe('No se pudo cargar');
  });

  it('si el canal no responde usa un mensaje propio', async () => {
    const rejected = await loadDashboard(() => Promise.reject(new Error('canal caído')));
    const withoutErrors = await loadDashboard(async () => ({ ok: false, errors: [] }));

    expect(rejected).toEqual({ status: 'failed', message: DASHBOARD_UNEXPECTED_MESSAGE });
    expect(withoutErrors).toEqual({ status: 'failed', message: DASHBOARD_UNEXPECTED_MESSAGE });
  });
});
