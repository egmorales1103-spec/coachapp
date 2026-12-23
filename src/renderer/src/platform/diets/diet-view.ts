import {
  appliesOn,
  type DietBody,
  PROGRAM_LIMITS,
  type ProgramDraft,
  parseProgramDraft,
} from '../../../../shared/platform/programs';
import {
  copyName,
  type FieldErrors,
  FORM_ERROR_KEY,
  fieldKey,
  insertAt,
  moveItem,
  NAME_ERROR_KEY,
  newId,
} from '../routines/routine-view';

export type MealForm = {
  id: string;
  name: string;
  time: string;
  weekdays: number[];
  description: string;
};

export type DietForm = { name: string; guidance: string; meals: MealForm[] };
export type MealRemoval = { meal: MealForm; index: number };
export type DietCheck = { ok: true; draft: ProgramDraft } | { ok: false; errors: FieldErrors };

export const HEALTH_REMINDER =
  'No escribas enfermedades, lesiones, alergias ni otros datos de salud de tu cliente.';

export const emptyMeal = (): MealForm => ({
  id: newId(),
  name: '',
  time: '',
  weekdays: [],
  description: '',
});

export const emptyDietForm = (): DietForm => ({ name: '', guidance: '', meals: [emptyMeal()] });

export const dietFormFrom = (name: string, body: DietBody): DietForm => ({
  name,
  guidance: body.guidance,
  meals: body.meals.map((meal) => ({
    ...meal,
    time: meal.time ?? '',
    weekdays: [...meal.weekdays],
  })),
});

export const canAddMeal = (form: DietForm): boolean => form.meals.length < PROGRAM_LIMITS.meals;

export const addMeal = (form: DietForm): DietForm =>
  canAddMeal(form) ? { ...form, meals: [...form.meals, emptyMeal()] } : form;

export const updateMeal = (
  form: DietForm,
  mealId: string,
  changes: Partial<Omit<MealForm, 'id'>>,
): DietForm => ({
  ...form,
  meals: form.meals.map((meal) => (meal.id === mealId ? { ...meal, ...changes } : meal)),
});

export function duplicateMeal(form: DietForm, mealId: string): DietForm {
  const index = form.meals.findIndex(({ id }) => id === mealId);
  const source = form.meals[index];
  if (!source || !canAddMeal(form)) return form;
  const copy = {
    ...source,
    id: newId(),
    name: source.name.trim() === '' ? '' : copyName(source.name),
  };
  return { ...form, meals: insertAt(form.meals, index + 1, copy) };
}

export const moveMeal = (form: DietForm, from: number, to: number): DietForm => ({
  ...form,
  meals: moveItem(form.meals, from, to),
});

export function removeMeal(
  form: DietForm,
  mealId: string,
): { form: DietForm; removal: MealRemoval } | null {
  const index = form.meals.findIndex(({ id }) => id === mealId);
  const meal = form.meals[index];
  if (!meal) return null;
  return {
    form: { ...form, meals: form.meals.filter(({ id }) => id !== mealId) },
    removal: { meal, index },
  };
}

export const restoreMeal = (form: DietForm, { meal, index }: MealRemoval): DietForm => ({
  ...form,
  meals: insertAt(form.meals, index, meal),
});

export function checkDiet(form: DietForm): DietCheck {
  const errors: Record<string, string> = {};
  if (form.name.trim() === '') errors[NAME_ERROR_KEY] = 'Escribí un nombre para la dieta.';
  for (const meal of form.meals) {
    if (meal.name.trim() === '') {
      errors[fieldKey(meal.id, 'name')] = 'Escribí un nombre para la comida.';
    }
    if (meal.description.trim() === '') {
      errors[fieldKey(meal.id, 'description')] = 'Escribí las indicaciones de esta comida.';
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const parsed = parseProgramDraft({
    kind: 'diet',
    name: form.name,
    body: {
      guidance: form.guidance,
      meals: form.meals.map((meal) => ({ ...meal, time: meal.time === '' ? null : meal.time })),
    },
  });
  return parsed.ok
    ? { ok: true, draft: parsed.value }
    : {
        ok: false,
        errors: { [FORM_ERROR_KEY]: parsed.errors[0]?.message ?? 'Revisá los datos de la dieta.' },
      };
}

export const REFERENCE_WEEK: readonly string[] = [
  '2026-12-07',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-11',
  '2026-12-12',
  '2026-12-13',
];

const timeOrder = (time: string): string => (time === '' ? '99:99' : time);

export function mealsOnWeekday(meals: readonly MealForm[], weekday: number): MealForm[] {
  const date = REFERENCE_WEEK[weekday - 1];
  if (!date) return [];
  return meals
    .filter((meal) => appliesOn(meal.weekdays, date))
    .sort((first, second) => timeOrder(first.time).localeCompare(timeOrder(second.time)));
}

export const mealCountLabel = (count: number): string => {
  if (count === 0) return 'Sin comidas';
  return count === 1 ? '1 comida' : `${count} comidas`;
};
