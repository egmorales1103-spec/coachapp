import {
  type DietBody,
  PROGRAM_LIMITS,
  type ProgramDraft,
  parseProgramDraft,
} from '../../../../shared/platform/programs';
import {
  copyName,
  countLabel,
  type FieldErrors,
  FORM_ERROR_KEY,
  fieldKey,
  GUIDANCE_ERROR_KEY,
  insertAt,
  moveItem,
  NAME_ERROR_KEY,
  newId,
  textProblem,
} from '../shared/form-view';
import { readClock } from '../shared/time-view';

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
  const check = (key: string, problem: string | null) => {
    if (problem) errors[key] = problem;
  };
  check(
    NAME_ERROR_KEY,
    form.name.trim() === ''
      ? 'Escribí un nombre para la dieta.'
      : textProblem(form.name, {
          label: 'Nombre de la dieta',
          max: PROGRAM_LIMITS.name,
          required: true,
        }),
  );
  check(
    GUIDANCE_ERROR_KEY,
    textProblem(form.guidance, {
      label: 'Indicaciones generales',
      max: PROGRAM_LIMITS.guidance,
      multiline: true,
    }),
  );
  for (const meal of form.meals) {
    check(
      fieldKey(meal.id, 'name'),
      meal.name.trim() === ''
        ? 'Escribí un nombre para la comida.'
        : textProblem(meal.name, { label: 'Comida', max: PROGRAM_LIMITS.name, required: true }),
    );
    if (meal.time.trim() !== '' && readClock(meal.time) === null) {
      errors[fieldKey(meal.id, 'time')] = 'Usá una hora de 00:00 a 23:59.';
    }
    check(
      fieldKey(meal.id, 'description'),
      meal.description.trim() === ''
        ? 'Escribí las indicaciones de esta comida.'
        : textProblem(meal.description, {
            label: 'Indicaciones',
            max: PROGRAM_LIMITS.mealDescription,
            multiline: true,
            required: true,
          }),
    );
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const parsed = parseProgramDraft({
    kind: 'diet',
    name: form.name,
    body: {
      guidance: form.guidance,
      meals: form.meals.map((meal) => ({ ...meal, time: readClock(meal.time) })),
    },
  });
  return parsed.ok
    ? { ok: true, draft: parsed.value }
    : {
        ok: false,
        errors: { [FORM_ERROR_KEY]: parsed.errors[0]?.message ?? 'Revisá los datos de la dieta.' },
      };
}

const timeOrder = ({ time }: MealForm): string => readClock(time) ?? '99:99';

export function mealsOnWeekday(meals: readonly MealForm[], weekday: number): MealForm[] {
  return meals
    .filter(({ weekdays }) => weekdays.length === 0 || weekdays.includes(weekday))
    .sort((first, second) => timeOrder(first).localeCompare(timeOrder(second)));
}

export const mealCountLabel = (count: number): string =>
  count === 0 ? 'Sin comidas' : countLabel(count, 'comida', 'comidas');
