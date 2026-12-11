import type { Dashboard, DashboardAmount } from '../../../shared/dashboard';
import type { Result } from '../../../shared/result';
import { dateParts, type IsoDate } from '../../../shared/rules/date';
import type { Money } from '../../../shared/rules/money';
import { loadFailureMessage } from '../follow-ups/next-follow-up-view';

export const DASHBOARD_TITLE = 'Inicio';
export const DASHBOARD_LOADING_LABEL = 'Cargando…';
export const DASHBOARD_FAILED_LABEL = 'No se pudo cargar';
export const DASHBOARD_UNEXPECTED_MESSAGE =
  'No se pudo leer el resumen. Tus datos siguen guardados. Intentá de nuevo.';
export const DASHBOARD_EMPTY_TITLE = 'Todavía no hay contactos';
export const DASHBOARD_EMPTY_DESCRIPTION =
  'Agregá tu primer contacto y acá vas a ver el resumen de tu negocio.';
export const GO_TO_CONTACTS_LABEL = 'Ir a Contactos';
export const INCLUDES_OVERDUE_LABEL = 'incluye vencidos';

export type DashboardLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'empty' }
  | { status: 'ready'; dashboard: Dashboard };

export async function loadDashboard(
  getDashboard: () => Promise<Result<Dashboard>>,
): Promise<DashboardLoad> {
  try {
    const result = await getDashboard();
    if (!result.ok) {
      return {
        status: 'failed',
        message: loadFailureMessage(result.errors, DASHBOARD_UNEXPECTED_MESSAGE),
      };
    }
    return result.value.contactCount === 0
      ? { status: 'empty' }
      : { status: 'ready', dashboard: result.value };
  } catch {
    return { status: 'failed', message: DASHBOARD_UNEXPECTED_MESSAGE };
  }
}

const longDateFormat = new Intl.DateTimeFormat('es-CR', { dateStyle: 'long', timeZone: 'UTC' });
const monthNameFormat = new Intl.DateTimeFormat('es-CR', { month: 'long', timeZone: 'UTC' });

function utcTimeOf(date: IsoDate): number {
  const { year, month, day } = dateParts(date);
  return Date.UTC(year, month - 1, day);
}

export function dataDateLabel(today: IsoDate): string {
  return `Datos al ${longDateFormat.format(utcTimeOf(today))}`;
}

export type DashboardCard = {
  id: 'income' | 'receivable' | 'overdue' | 'newLeads' | 'overdueFollowUps';
  title: string;
  figure: { kind: 'money'; money: Money } | { kind: 'count'; count: number };
  details: string[];
};

const quantityLabel = (count: number, singular: string, plural: string): string =>
  `${count} ${count === 1 ? singular : plural}`;

const moneyFigure = ({ totalCents, currency }: DashboardAmount): DashboardCard['figure'] => ({
  kind: 'money',
  money: { amountCents: totalCents, currency },
});

export function dashboardCards(dashboard: Dashboard): DashboardCard[] {
  const { income, receivable, overdue, newLeads, overdueFollowUps } = dashboard;
  const monthName = monthNameFormat.format(utcTimeOf(dashboard.today));
  return [
    {
      id: 'income',
      title: `Ingresos de ${monthName}`,
      figure: moneyFigure(income),
      details: [quantityLabel(income.count, 'pago', 'pagos')],
    },
    {
      id: 'receivable',
      title: 'Por cobrar',
      figure: moneyFigure(receivable),
      details: [quantityLabel(receivable.count, 'cobro', 'cobros'), INCLUDES_OVERDUE_LABEL],
    },
    {
      id: 'overdue',
      title: 'Vencido',
      figure: moneyFigure(overdue),
      details: [quantityLabel(overdue.count, 'cobro', 'cobros')],
    },
    {
      id: 'newLeads',
      title: `Leads nuevos de ${monthName}`,
      figure: { kind: 'count', count: newLeads.count },
      details: [],
    },
    {
      id: 'overdueFollowUps',
      title: 'Seguimientos atrasados',
      figure: { kind: 'count', count: overdueFollowUps.count },
      details: [],
    },
  ];
}
