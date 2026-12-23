import type { ClientEvent, WorkoutEvent } from '../../shared/platform/client-events';
import { type RoutineDay, routineDaysOn } from '../../shared/platform/programs';
import type {
  ClientSnapshot,
  PublishedCharge,
  PublishedRoutine,
} from '../../shared/platform/snapshot';
import { chargeStatus, DAYS_BEFORE_DUE } from '../../shared/rules/billing';
import { addDays, type IsoDate } from '../../shared/rules/date';
import { workoutsIn } from '../workout/workout-history';

export interface PlannedDay {
  routine: PublishedRoutine;
  day: RoutineDay;
}

export interface TodayTraining {
  waiting: PlannedDay[];
  finished: WorkoutEvent[];
}

const canBeTrained = ({ day }: PlannedDay): boolean => day.exercises.length > 0;

export const plannedDaysOn = (snapshot: ClientSnapshot, date: IsoDate): PlannedDay[] =>
  snapshot.routines
    .flatMap((routine) => routineDaysOn(routine.body, date).map((day) => ({ routine, day })))
    .filter(canBeTrained);

export function trainingToday(
  snapshot: ClientSnapshot,
  events: readonly ClientEvent[],
  today: IsoDate,
): TodayTraining {
  const finished = workoutsIn(events).filter(({ performedOn }) => performedOn === today);
  const doneDays = new Set(finished.map(({ dayId }) => dayId));
  return {
    waiting: plannedDaysOn(snapshot, today).filter(({ day }) => !doneDays.has(day.id)),
    finished,
  };
}

export function nextTraining(
  snapshot: ClientSnapshot,
  today: IsoDate,
): { date: IsoDate; planned: PlannedDay } | null {
  for (let offset = 1; offset <= 7; offset += 1) {
    const date = addDays(today, offset);
    const [planned] = plannedDaysOn(snapshot, date);
    if (planned) return { date, planned };
  }
  return null;
}

export function findPlannedDay(snapshot: ClientSnapshot | null, dayId: string): PlannedDay | null {
  for (const routine of snapshot?.routines ?? []) {
    const day = routine.body.days.find(({ id }) => id === dayId);
    if (day) return { routine, day };
  }
  return null;
}

export type ChargeUrgency = 'vencido' | 'pendiente';

export interface PendingCharge {
  charge: PublishedCharge;
  urgency: ChargeUrgency;
}

export function pendingCharges(
  charges: readonly PublishedCharge[],
  today: IsoDate,
): PendingCharge[] {
  const lastShownDay = addDays(today, DAYS_BEFORE_DUE);
  return charges
    .flatMap((charge): PendingCharge[] => {
      const status = chargeStatus(
        { dueDate: charge.dueOn, paidOn: charge.paidOn, voided: false },
        today,
      );
      if (!status.ok) return [];
      if (status.value === 'vencido') return [{ charge, urgency: 'vencido' }];
      const isNear = status.value === 'pendiente' && charge.dueOn <= lastShownDay;
      return isNear ? [{ charge, urgency: 'pendiente' }] : [];
    })
    .sort((first, second) => first.charge.dueOn.localeCompare(second.charge.dueOn));
}
