import {
  type ChargeFilter,
  type ChargeList,
  type ChargeListRow,
  parseChargeFilter,
} from '../../shared/charge-list';
import { readOwnField } from '../../shared/own-field';
import { fail, ok, type Result } from '../../shared/result';
import { type ChargeStatus, chargeStatus } from '../../shared/rules/billing';
import type { IsoDate } from '../../shared/rules/date';
import { ACCEPTED_CURRENCIES } from '../../shared/rules/money';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import { readToday } from '../handler-input';
import { reminderBlockOf } from '../whatsapp/eligibility';
import { CHARGE_COLUMNS, chargeStateOf } from './repository';
import { sumChargeAmounts } from './totals';

type SelectedRow = Omit<ChargeListRow, 'status' | 'reminder_blocked_by'> & {
  contact_phone: string | null;
};

interface FilterPlan {
  where: string;
  orderBy: string;
  statuses: readonly ChargeStatus[];
  usesToday: boolean;
}

const OPEN_OR_CONTRADICTORY = '(c.paid_on IS NULL) = (c.voided_on IS NULL)';

const FILTER_PLANS: Record<ChargeFilter, FilterPlan> = {
  'por-cobrar': {
    where: OPEN_OR_CONTRADICTORY,
    orderBy: 'c.due_on ASC, c.id ASC',
    statuses: ['pendiente', 'vencido'],
    usesToday: false,
  },
  vencido: {
    where: `${OPEN_OR_CONTRADICTORY} AND (c.due_on < ? OR c.paid_on IS NOT NULL)`,
    orderBy: 'c.due_on ASC, c.id ASC',
    statuses: ['vencido'],
    usesToday: true,
  },
  pagado: {
    where: 'c.paid_on IS NOT NULL',
    orderBy: 'c.paid_on DESC, c.id DESC',
    statuses: ['pagado'],
    usesToday: false,
  },
  anulado: {
    where: 'c.voided_on IS NOT NULL',
    orderBy: 'c.voided_on DESC, c.id DESC',
    statuses: ['anulado'],
    usesToday: false,
  },
  todos: {
    where: '1 = 1',
    orderBy: 'c.due_on DESC, c.id DESC',
    statuses: ['pendiente', 'vencido', 'pagado', 'anulado'],
    usesToday: false,
  },
};

const QUALIFIED_CHARGE_COLUMNS = CHARGE_COLUMNS.split(', ')
  .map((column) => `c.${column}`)
  .join(', ');

const chargesLoadFailed = () =>
  fail(
    'charges-load-failed',
    'No se pudieron leer los cobros. Intentá de nuevo; si sigue pasando, revisá que el archivo no esté abierto en otro programa.',
  );

function selectChargeRows(db: AppDatabase, plan: FilterPlan, today: IsoDate): SelectedRow[] {
  const sql = `SELECT ${QUALIFIED_CHARGE_COLUMNS}, m.contact_id AS contact_id, m.closed_on AS membership_closed_on, ct.name AS contact_name, ct.phone AS contact_phone, p.name AS plan_name FROM charges c JOIN memberships m ON m.id = c.membership_id JOIN contacts ct ON ct.id = m.contact_id JOIN plans p ON p.id = m.plan_id WHERE ${plan.where} ORDER BY ${plan.orderBy}`;
  return plan.usesToday
    ? db.prepare<[IsoDate], SelectedRow>(sql).all(today)
    : db.prepare<[], SelectedRow>(sql).all();
}

export function readListedCharges(
  db: AppDatabase,
  filter: ChargeFilter,
  today: IsoDate,
): ChargeListRow[] {
  const plan = FILTER_PLANS[filter];
  const charges: ChargeListRow[] = [];
  for (const row of selectChargeRows(db, plan, today)) {
    const status = chargeStatus(chargeStateOf(row), today);
    if (!status.ok) throw new Error('hay un cobro en un estado imposible');
    if (!plan.statuses.includes(status.value)) continue;
    const { contact_phone, ...charge } = row;
    charges.push({
      ...charge,
      status: status.value,
      reminder_blocked_by: reminderBlockOf(status.value, contact_phone),
    });
  }
  return charges;
}

export function listChargesHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ChargeList> {
  const filter = parseChargeFilter(readOwnField(input, 'filter'));
  if (!filter.ok) return filter;
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const charges = readListedCharges(db, filter.value, todayDate.value);
    const total = sumChargeAmounts(charges, ACCEPTED_CURRENCIES[0]);
    return ok({
      today: todayDate.value,
      charges,
      count: charges.length,
      ...total,
    });
  } catch (error) {
    return logFailure('charges:list', error, chargesLoadFailed());
  }
}
