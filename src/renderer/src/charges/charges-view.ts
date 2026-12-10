import type {
  ChargeFilter,
  ChargeListRow,
  ListedCharge,
  ReminderBlock,
} from '../../../shared/charge-list';
import type { Result, RuleError } from '../../../shared/result';
import { type ChargeStatus, VOID_REASON_MAX_LENGTH } from '../../../shared/rules/billing';
import type { Currency } from '../../../shared/rules/money';
import { formatCreatedOn } from '../contacts/contacts-view';
import { formatMoney } from '../money/money-format';

export const CHARGES_TITLE = 'Cobros';
export const DEFAULT_CHARGE_FILTER: ChargeFilter = 'por-cobrar';
export const CHARGE_TABLE_HEADERS = [
  'Contacto',
  'Plan',
  'Mes',
  'Fecha límite',
  'Monto',
  'Estado',
  'Acciones',
];
export const CHARGES_LOAD_UNEXPECTED_MESSAGE =
  'No se pudieron cargar los cobros. Tus datos siguen guardados. Intentá de nuevo.';
export const CHARGES_ACTION_UNEXPECTED_MESSAGE =
  'No se pudo completar la acción. Revisá la lista y probá de nuevo.';
export const MEMBERSHIP_CLOSED_LABEL = 'Membresía cerrada';
export const CANCEL_LABEL = 'Cancelar';
export const PAID_ON_LABEL = 'Fecha de pago';
export const REASON_LABEL = 'Motivo';
export const REASON_REQUIRED_MESSAGE = 'Escribí el motivo.';
export const PAID_ON_REQUIRED_MESSAGE = 'Elegí la fecha en que se recibió el pago.';
export const PAID_ON_FUTURE_MESSAGE = 'La fecha de pago no puede ser posterior a hoy.';
export const REMINDER_LABEL = 'Recordar por WhatsApp';
export const REMINDER_OPENING_LABEL = 'Abriendo…';
export const REMINDER_ATTEMPTED_MESSAGE =
  'Se intentó abrir WhatsApp con el mensaje escrito. Si no se abrió, revisá tu conexión o que WhatsApp esté instalado.';
export const REMINDER_UNEXPECTED_MESSAGE =
  'No se pudo completar el recordatorio. Revisá si WhatsApp se abrió antes de intentar de nuevo.';

export const CHARGE_FILTER_OPTIONS: readonly { value: ChargeFilter; label: string }[] = [
  { value: 'por-cobrar', label: 'Por cobrar' },
  { value: 'vencido', label: 'Vencidos' },
  { value: 'pagado', label: 'Pagados' },
  { value: 'anulado', label: 'Anulados' },
  { value: 'todos', label: 'Todos' },
];

export type ChargeActionKind = 'pay' | 'voidPayment' | 'void' | 'undoVoid';

type ActionView = {
  rowLabel: string;
  confirmLabel: string;
  savingLabel: string;
  successMessage: string;
  needsReason: boolean;
};

const ACTION_VIEWS: Record<ChargeActionKind, ActionView> = {
  pay: {
    rowLabel: 'Registrar pago',
    confirmLabel: 'Registrar el pago',
    savingLabel: 'Registrando…',
    successMessage: 'Pago registrado.',
    needsReason: false,
  },
  voidPayment: {
    rowLabel: 'Anular pago',
    confirmLabel: 'Anular el pago',
    savingLabel: 'Anulando…',
    successMessage: 'Pago anulado. El cobro volvió a la lista de por cobrar.',
    needsReason: true,
  },
  void: {
    rowLabel: 'Anular cobro',
    confirmLabel: 'Anular el cobro',
    savingLabel: 'Anulando…',
    successMessage: 'Cobro anulado.',
    needsReason: true,
  },
  undoVoid: {
    rowLabel: 'Deshacer anulación',
    confirmLabel: 'Deshacer la anulación',
    savingLabel: 'Deshaciendo…',
    successMessage: 'Anulación deshecha. El cobro volvió a su estado anterior.',
    needsReason: true,
  },
};

const ACTIONS_BY_STATUS: Record<ChargeStatus, readonly ChargeActionKind[]> = {
  pendiente: ['pay', 'void'],
  vencido: ['pay', 'void'],
  pagado: ['voidPayment'],
  anulado: ['undoVoid'],
};

export function chargeActionsFor(status: ChargeStatus): readonly ChargeActionKind[] {
  return ACTIONS_BY_STATUS[status];
}

export function actionView(kind: ChargeActionKind): ActionView {
  return ACTION_VIEWS[kind];
}

export function isActionAvailable(charge: ListedCharge | undefined, kind: ChargeActionKind) {
  return charge !== undefined && ACTIONS_BY_STATUS[charge.status].includes(kind);
}

export function paidOnError(paidOn: string, today: string): string | null {
  if (paidOn.trim() === '') return PAID_ON_REQUIRED_MESSAGE;
  return paidOn > today ? PAID_ON_FUTURE_MESSAGE : null;
}

export function reasonLength(reason: string): number {
  return [...reason.trim()].length;
}

export function reasonCounterLabel(reason: string): string {
  return `${reasonLength(reason)} de ${VOID_REASON_MAX_LENGTH} caracteres`;
}

export function reasonError(reason: string): string | null {
  const length = reasonLength(reason);
  if (length === 0) return REASON_REQUIRED_MESSAGE;
  return length > VOID_REASON_MAX_LENGTH
    ? `El motivo no puede tener más de ${VOID_REASON_MAX_LENGTH} caracteres.`
    : null;
}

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

export type ActionErrorView = {
  paidOnMessage: string | null;
  reasonMessage: string | null;
  generalMessage: string | null;
};

export function actionErrorView(errors: readonly RuleError[]): ActionErrorView {
  const view: ActionErrorView = { paidOnMessage: null, reasonMessage: null, generalMessage: null };
  for (const { code, message } of errors) {
    if (code.startsWith('paid-on-') || code.startsWith('date-')) {
      view.paidOnMessage ??= message;
    } else if (code.startsWith('reason-')) {
      view.reasonMessage ??= message;
    } else {
      view.generalMessage ??= message;
    }
  }
  return view;
}

export const ACTION_UNEXPECTED_ERROR_VIEW: ActionErrorView = {
  paidOnMessage: null,
  reasonMessage: null,
  generalMessage: CHARGES_ACTION_UNEXPECTED_MESSAGE,
};

export type PageNotice = { tone: 'success' | 'error'; text: string };

const REMINDER_BLOCK_REASONS: Record<Exclude<ReminderBlock, 'charge-not-remindable'>, string> = {
  'phone-missing': 'Sin teléfono',
  'phone-invalid': 'Teléfono no válido',
};

export function reminderButtonFor({
  reminder_blocked_by: block,
}: ChargeListRow): { blockedReason: string | null } | null {
  if (block === 'charge-not-remindable') return null;
  return { blockedReason: block === null ? null : REMINDER_BLOCK_REASONS[block] };
}

export async function openReminderOnce(
  chargeId: number,
  openingIds: Set<number>,
  openReminder: (input: { chargeId: number }) => Promise<Result<null>>,
): Promise<PageNotice | null> {
  if (openingIds.has(chargeId)) return null;
  openingIds.add(chargeId);
  try {
    const result = await openReminder({ chargeId });
    return result.ok
      ? { tone: 'success', text: REMINDER_ATTEMPTED_MESSAGE }
      : { tone: 'error', text: result.errors[0]?.message ?? REMINDER_UNEXPECTED_MESSAGE };
  } catch {
    return { tone: 'error', text: REMINDER_UNEXPECTED_MESSAGE };
  } finally {
    openingIds.delete(chargeId);
  }
}
