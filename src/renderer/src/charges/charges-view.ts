import type { ChargeFilter } from '../../../shared/charge-list';
import type { RuleError } from '../../../shared/result';
import type { Currency } from '../../../shared/rules/money';
import { formatCreatedOn } from '../contacts/contacts-view';
import { formatMoney } from '../money/money-format';

export const CHARGES_TITLE = 'Cobros';
export const DEFAULT_CHARGE_FILTER: ChargeFilter = 'por-cobrar';
export const CHARGE_TABLE_HEADERS = ['Contacto', 'Plan', 'Mes', 'Fecha límite', 'Monto', 'Estado'];
export const CHARGES_LOAD_UNEXPECTED_MESSAGE =
  'No se pudieron cargar los cobros. Tus datos siguen guardados. Intentá de nuevo.';
export const MEMBERSHIP_CLOSED_LABEL = 'Membresía cerrada';

export const CHARGE_FILTER_OPTIONS: readonly { value: ChargeFilter; label: string }[] = [
  { value: 'por-cobrar', label: 'Por cobrar' },
  { value: 'vencido', label: 'Vencidos' },
  { value: 'pagado', label: 'Pagados' },
  { value: 'anulado', label: 'Anulados' },
  { value: 'todos', label: 'Todos' },
];

export function chargesSummaryLabel(count: number, totalCents: number, currency: Currency): string {
  if (count === 0) return 'Sin cobros';
  const noun = count === 1 ? 'cobro' : 'cobros';
  return `${count} ${noun} · ${formatMoney({ amountCents: totalCents, currency })}`;
}

export function emptyChargesView(filter: ChargeFilter): { title: string; description: string } {
  const titles: Record<ChargeFilter, string> = {
    'por-cobrar': 'No hay cobros por cobrar',
    vencido: 'No hay cobros vencidos',
    pagado: 'No hay cobros pagados',
    anulado: 'No hay cobros anulados',
    todos: 'Todavía no hay cobros',
  };
  const descriptions: Record<ChargeFilter, string> = {
    'por-cobrar': 'Estás al día. Los cobros nuevos aparecen 7 días antes de su fecha límite.',
    vencido: 'Ningún cobro pasó de su fecha límite sin pagarse.',
    pagado: 'Cuando registres un pago, el cobro aparece acá.',
    anulado: 'Los cobros que anules aparecen acá y se pueden recuperar.',
    todos: 'Los cobros se crean al pasar un contacto a cliente con una membresía.',
  };
  return { title: titles[filter], description: descriptions[filter] };
}

export function paidOnLabel(paidOn: string): string {
  return `Pagado el ${formatCreatedOn(paidOn)}`;
}

export function chargesLoadFailureMessage(errors: readonly RuleError[]): string {
  return errors[0]?.message ?? CHARGES_LOAD_UNEXPECTED_MESSAGE;
}
