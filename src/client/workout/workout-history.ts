import type { ClientEvent, LoggedSet, WorkoutEvent } from '../../shared/platform/client-events';
import type { RoutineExercise } from '../../shared/platform/programs';

const SECONDS_PER_REP = 4;
const SETUP_SECONDS = 15;

export const workoutsIn = (events: readonly ClientEvent[]): WorkoutEvent[] =>
  events
    .filter((event) => event.type === 'workout')
    .sort((first, second) => second.startedAt.localeCompare(first.startedAt));

const inSetOrder = (sets: readonly LoggedSet[]): LoggedSet[] =>
  [...sets].sort((first, second) => first.setNumber - second.setNumber);

function lastSetsOf(entry: RoutineExercise, workouts: readonly WorkoutEvent[]): LoggedSet[] {
  for (const { sets } of workouts) {
    const sameEntry = sets.filter((set) => set.entryId === entry.id);
    if (sameEntry.length > 0) return inSetOrder(sameEntry);
    const sameExercise = sets.filter((set) => set.exerciseId === entry.exerciseId);
    const [first] = sameExercise;
    if (first) return inSetOrder(sameExercise.filter((set) => set.entryId === first.entryId));
  }
  return [];
}

export function referencesFor(
  entries: readonly RoutineExercise[],
  events: readonly ClientEvent[],
): Record<string, LoggedSet[]> {
  const workouts = workoutsIn(events);
  return Object.fromEntries(entries.map((entry) => [entry.id, lastSetsOf(entry, workouts)]));
}

export function estimatedMinutes(entries: readonly RoutineExercise[]): number {
  const seconds = entries.reduce((total, { sets, repsMax, restSeconds }) => {
    const working = repsMax * SECONDS_PER_REP + SETUP_SECONDS;
    return total + sets * (working + restSeconds);
  }, 0);
  return Math.max(5, Math.round(seconds / 300) * 5);
}

export const totalVolumeGrams = (sets: readonly LoggedSet[]): number =>
  sets.reduce((total, { reps, loadGrams }) => total + reps * (loadGrams ?? 0), 0);
