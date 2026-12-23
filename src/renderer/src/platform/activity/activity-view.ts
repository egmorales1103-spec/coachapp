import type { WorkoutResult } from '../../../../shared/platform/coach-ipc';
import type { IsoDate } from '../../../../shared/rules/date';
import { newestFirst } from '../client/client-space-view';
import { dayLabel } from '../shared/time-view';

export const ACTIVITY_TITLE = 'Actividad';
export const ACTIVITY_LOAD_ERROR = 'No se pudo cargar la actividad.';
export const ACTIVITY_UNEXPECTED_MESSAGE =
  'Lo que ya llegó sigue guardado en tu computadora. Probá de nuevo.';

export type WorkoutGroup = { date: string; label: string; workouts: WorkoutResult[] };

export function workoutsByDate(workouts: readonly WorkoutResult[], today: IsoDate): WorkoutGroup[] {
  const groups = new Map<string, WorkoutResult[]>();
  for (const workout of newestFirst(workouts)) {
    groups.set(workout.performedOn, [...(groups.get(workout.performedOn) ?? []), workout]);
  }
  return [...groups]
    .sort(([first], [second]) => second.localeCompare(first))
    .map(([date, entries]) => ({ date, label: dayLabel(date, today), workouts: entries }));
}
