import type { ChargeListRow } from '../../shared/charge-list';
import type { Dashboard, DashboardAmount } from '../../shared/dashboard';
import { fail, ok, type Result } from '../../shared/result';
import { type IsoDate, type Period, periodOf } from '../../shared/rules/date';
import { isFollowUpOverdue } from '../../shared/rules/follow-up';
import { ACCEPTED_CURRENCIES } from '../../shared/rules/money';
import { readListedCharges } from '../charges/list';
import { sumChargeAmounts } from '../charges/totals';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import { listPendingFollowUpsWithStage } from '../follow-ups/repository';
import { readToday } from '../handler-input';

const dashboardLoadFailed = () =>
  fail(
    'dashboard-load-failed',
    'No se pudo leer el resumen. Intentá de nuevo; si sigue pasando, revisá que el archivo no esté abierto en otro programa.',
  );

const amountOf = (charges: readonly ChargeListRow[]): DashboardAmount => ({
  count: charges.length,
  ...sumChargeAmounts(charges, ACCEPTED_CURRENCIES[0]),
});

const countContacts = (db: AppDatabase): number =>
  db.prepare<[], number>('SELECT COUNT(*) FROM contacts').pluck().get() as number;

const countContactsCreatedIn = (db: AppDatabase, month: Period): number =>
  db
    .prepare<[Period], number>('SELECT COUNT(*) FROM contacts WHERE substr(created_on, 1, 7) = ?')
    .pluck()
    .get(month) as number;

const countOverdueFollowUps = (db: AppDatabase, today: IsoDate): number =>
  listPendingFollowUpsWithStage(db).filter((followUp) =>
    isFollowUpOverdue(followUp, followUp.stage, today),
  ).length;

function readDashboard(db: AppDatabase, today: IsoDate): Dashboard {
  const month = periodOf(today);
  const charges = readListedCharges(db, 'todos', today);
  const paidThisMonth = charges.filter(
    ({ status, paid_on }) => status === 'pagado' && paid_on?.startsWith(month),
  );
  const receivable = charges.filter(({ status }) => status === 'pendiente' || status === 'vencido');
  const overdue = charges.filter(({ status }) => status === 'vencido');
  return {
    today,
    month,
    income: amountOf(paidThisMonth),
    receivable: amountOf(receivable),
    overdue: amountOf(overdue),
    newLeads: { count: countContactsCreatedIn(db, month) },
    overdueFollowUps: { count: countOverdueFollowUps(db, today) },
    contactCount: countContacts(db),
  };
}

export function getDashboardHandler(
  db: AppDatabase,
  today: () => string = localToday,
): Result<Dashboard> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    return ok(db.transaction(() => readDashboard(db, todayDate.value))());
  } catch (error) {
    return logFailure('dashboard:get', error, dashboardLoadFailed());
  }
}
