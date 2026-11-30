import { fail, ok, type Result } from '../result';
import {
  addDays,
  daysInMonth,
  type IsoDate,
  makeDate,
  nextPeriod,
  type Period,
  periodOf,
} from './date';
import type { Membership } from './membership';
import type { Money } from './money';

// D4: el cobro nace 7 días antes de su fecha límite.
export const DAYS_BEFORE_DUE = 7;

export interface PlannedCharge {
  period: Period;
  dueDate: IsoDate;
  amount: Money;
}

// Fecha límite de un periodo (D4, D26): el día de la membresía dentro del mes,
// y si el mes es más corto (31 en abril, 29 en febrero común) el último día.
export function dueDateOf(period: Period, dayOfMonth: number): IsoDate {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return makeDate(year, month, Math.min(dayOfMonth, daysInMonth(year, month)));
}

// D5: el primer mes vence el día de inicio, aunque el día de la membresía se
// haya editado después. Los demás meses usan el día de la membresía.
function dueDateFor(membership: Membership, period: Period): IsoDate {
  return period === periodOf(membership.startDate)
    ? membership.startDate
    : dueDateOf(period, membership.dayOfMonth);
}

export interface GenerationResult {
  charges: PlannedCharge[];
  warning: string | null;
}

// Qué cobros hay que crear hoy. Pura: «hoy» y lo que ya existe entran como
// parámetros, así abrir dos veces el mismo día da lista vacía la segunda vez
// (idempotencia) y los meses sin abrir se recuperan solos (D2).
// `existingPeriods` debe incluir los cobros anulados: un anulado ocupa su
// periodo y no se vuelve a generar (D27).
// `lastSeenOn` es la mayor fecha con la que la app corrió antes (null si nunca).
export function generateCharges(
  membership: Membership,
  existingPeriods: readonly Period[],
  today: IsoDate,
  lastSeenOn: IsoDate | null,
): GenerationResult {
  // D20: si el reloj retrocedió, no se genera nada y se avisa. Un cobro creado
  // con una fecha equivocada es peor que uno que llega tarde.
  if (lastSeenOn !== null && today < lastSeenOn) {
    return {
      charges: [],
      warning:
        'La fecha de la computadora es anterior a la última vez que se abrió la app. No se generaron cobros; revisá el reloj.',
    };
  }
  const existing = new Set(existingPeriods);
  const charges: PlannedCharge[] = [];
  let period = periodOf(membership.startDate);
  for (;;) {
    const dueDate = dueDateFor(membership, period);
    // Las fechas límite solo avanzan: si este no nació, los siguientes tampoco.
    if (addDays(dueDate, -DAYS_BEFORE_DUE) > today) break;
    if (!existing.has(period)) charges.push({ period, dueDate, amount: membership.price });
    period = nextPeriod(period);
  }
  return { charges, warning: null };
}

// D25: cuántos cobros se crearán al confirmar la membresía, para mostrarlo antes.
export function previewChargeCount(membership: Membership, today: IsoDate): number {
  return generateCharges(membership, [], today, null).charges.length;
}

export type ChargeStatus = 'pendiente' | 'vencido' | 'pagado' | 'anulado';

export interface ChargeState {
  dueDate: IsoDate;
  paidOn: IsoDate | null;
  voided: boolean;
}

// El estado se calcula, no se guarda (D3). Sin pagos parciales (D11): o hay
// fecha de pago o no la hay. Vencido empieza el día siguiente a la fecha límite.
export function chargeStatus(charge: ChargeState, today: IsoDate): Result<ChargeStatus> {
  // D27: un cobro pagado no se anula sin anular antes su pago.
  if (charge.voided && charge.paidOn) {
    return fail('charge-inconsistent', 'Un cobro no puede estar pagado y anulado a la vez.');
  }
  if (charge.voided) return ok('anulado');
  if (charge.paidOn) return ok('pagado');
  return ok(today > charge.dueDate ? 'vencido' : 'pendiente');
}
