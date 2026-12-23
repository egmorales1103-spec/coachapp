import type { ClientEvent } from '../../shared/platform/client-events';
import { appliesOn, type DietMeal, weekdayOf } from '../../shared/platform/programs';
import type { PublishedDiet } from '../../shared/platform/snapshot';
import { addDays, type IsoDate } from '../../shared/rules/date';

export function mealsOn(diet: PublishedDiet | null, date: IsoDate): DietMeal[] {
  const meals = (diet?.body.meals ?? []).filter(({ weekdays }) => appliesOn(weekdays, date));
  const everyMealHasTime = meals.every(({ time }) => time !== null);
  return everyMealHasTime
    ? meals.sort((first, second) => (first.time ?? '').localeCompare(second.time ?? ''))
    : meals;
}

export function doneMealsOn(events: readonly ClientEvent[], date: IsoDate): ReadonlySet<string> {
  const latest = new Map<string, { changedAt: string; isDone: boolean }>();
  for (const event of events) {
    if (event.type !== 'meal-check' || event.checkedOn !== date) continue;
    const previous = latest.get(event.mealId);
    if (!previous || event.changedAt >= previous.changedAt) latest.set(event.mealId, event);
  }
  return new Set([...latest].filter(([, { isDone }]) => isDone).map(([mealId]) => mealId));
}

export function nextChangeAt(
  events: readonly ClientEvent[],
  { mealId, date, now }: { mealId: string; date: IsoDate; now: Date },
): string {
  const known = events
    .filter((event) => event.type === 'meal-check')
    .filter((event) => event.mealId === mealId && event.checkedOn === date)
    .map(({ changedAt }) => Date.parse(changedAt) + 1);
  return new Date(Math.max(now.getTime(), ...known)).toISOString();
}

export function weekOf(today: IsoDate): IsoDate[] {
  const monday = addDays(today, 1 - weekdayOf(today));
  return Array.from({ length: 7 }, (_, offset) => addDays(monday, offset));
}

export const firstLineOf = (text: string): string => text.split('\n')[0] ?? '';
