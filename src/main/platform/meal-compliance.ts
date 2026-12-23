import type { MealCheckEvent } from '../../shared/platform/client-events';
import type { MealCompliance } from '../../shared/platform/coach-ipc';
import { appliesOn, type DietBody } from '../../shared/platform/programs';
import type { PublishedDiet } from '../../shared/platform/snapshot';
import { addDays, type IsoDate } from '../../shared/rules/date';
import { localToday } from '../clock';
import type { ProgramRow } from './programs-repository';

export const COMPLIANCE_DAYS = 14;

export const firstComplianceDay = (today: IsoDate): IsoDate => addDays(today, 1 - COMPLIANCE_DAYS);

export interface ComplianceInput {
  today: IsoDate;
  checks: readonly MealCheckEvent[];
  published: PublishedDiet | null;
  diets: readonly ProgramRow[];
}

interface DietOfDay {
  id: string;
  body: DietBody;
}

function findDiet(id: string, { published, diets }: ComplianceInput): DietOfDay | null {
  if (published?.id === id) return published;
  const diet = diets.find(({ uid }) => uid === id);
  return diet ? { id, body: JSON.parse(diet.body) as DietBody } : null;
}

function publishedDietOn(date: string, { published, diets }: ComplianceInput): DietOfDay | null {
  const createdAt = diets.find(({ uid }) => uid === published?.id)?.created_at;
  return createdAt !== undefined && localToday(new Date(createdAt)) <= date ? published : null;
}

function complianceOn(date: string, input: ComplianceInput): MealCompliance {
  const checks = input.checks.filter(
    ({ checkedOn, dietId }) => checkedOn === date && findDiet(dietId, input) !== null,
  );
  const lastDietId = checks.at(-1)?.dietId;
  const diet =
    lastDietId === undefined ? publishedDietOn(date, input) : findDiet(lastDietId, input);
  if (diet === null) return { date, done: 0, planned: 0 };
  const isDone = new Map(
    checks.filter(({ dietId }) => dietId === diet.id).map((check) => [check.mealId, check.isDone]),
  );
  const planned = diet.body.meals.filter(({ weekdays }) => appliesOn(weekdays, date));
  const done = planned.filter(({ id }) => isDone.get(id) === true);
  return { date, done: done.length, planned: planned.length };
}

export function readMealCompliance(input: ComplianceInput): MealCompliance[] {
  const first = firstComplianceDay(input.today);
  return Array.from({ length: COMPLIANCE_DAYS }, (_, day) =>
    complianceOn(addDays(first, day), input),
  );
}
