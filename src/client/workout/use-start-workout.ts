import type { IsoDate } from '../../shared/rules/date';
import { useClientState, useServices, useToday } from '../shell/client-context';
import { goTo } from '../shell/route';
import type { PlannedDay } from '../today/today-view';
import { unlockRestSound } from './rest-signal';
import { referencesFor } from './workout-history';
import { startWorkout } from './workout-session';

export function useStartWorkout(): (planned: PlannedDay) => void {
  const { store } = useServices();
  const { events } = useClientState();
  const today: IsoDate = useToday();
  return ({ routine, day }) => {
    unlockRestSound();
    const session = startWorkout({
      id: crypto.randomUUID(),
      routine,
      day,
      now: new Date(),
      today,
      references: referencesFor(day.exercises, events),
    });
    void store.startWorkout(session);
    goTo('entrenar');
  };
}
