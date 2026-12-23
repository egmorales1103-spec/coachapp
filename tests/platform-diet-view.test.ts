import { describe, expect, test } from 'vitest';
import {
  addMeal,
  checkDiet,
  type DietForm,
  dietFormFrom,
  duplicateMeal,
  mealsOnWeekday,
  moveMeal,
  removeMeal,
  restoreMeal,
} from '../src/renderer/src/platform/diets/diet-view';
import { readClock } from '../src/renderer/src/platform/shared/time-view';
import {
  programLines,
  programSummary,
  templatesOf,
  usedWeekdays,
} from '../src/renderer/src/platform/templates/programs-view';
import type { Program } from '../src/shared/platform/coach-ipc';
import { PROGRAM_LIMITS } from '../src/shared/platform/programs';

const BREAKFAST_ID = '00000000-0000-4000-8000-000000000001';
const DINNER_ID = '00000000-0000-4000-8000-000000000002';

const form: DietForm = {
  name: 'Semana',
  guidance: '',
  meals: [
    { id: DINNER_ID, name: 'Cena', time: '19:00', weekdays: [1], description: 'Sopa' },
    { id: BREAKFAST_ID, name: 'Desayuno', time: '07:00', weekdays: [], description: 'Fruta\nCafé' },
  ],
};

const diet: Program = {
  id: 1,
  uid: '00000000-0000-4000-8000-000000000003',
  contactId: null,
  updatedAt: '2026-12-01T12:00:00.000Z',
  kind: 'diet',
  name: 'Semana',
  body: {
    guidance: '',
    meals: form.meals.map((meal) => ({ ...meal, time: meal.time || null })),
  },
};

describe('armar una dieta', () => {
  test('guarda los saltos de línea y vuelve igual al formulario', () => {
    const checked = checkDiet(form);
    if (!checked.ok || checked.draft.kind !== 'diet') throw new Error('Debió ser válida');
    expect(dietFormFrom(checked.draft.name, checked.draft.body)).toEqual(form);
  });

  test('marca en su campo los caracteres que no se permiten, con el nombre de la pantalla', () => {
    const [meal] = form.meals;
    if (!meal) throw new Error('Falta la comida de prueba');
    const checked = checkDiet({
      name: 'Se\u0007mana',
      guidance: 'Agua\u202Efría',
      meals: [{ ...meal, name: 'Ce\u0007na', description: 'So\u0007pa' }],
    });
    if (checked.ok) throw new Error('Debió tener errores');
    expect(checked.errors).toEqual({
      name: 'Nombre de la dieta: tiene caracteres que no se permiten.',
      guidance: 'Indicaciones generales: tiene caracteres que no se permiten.',
      [`${meal.id}.name`]: 'Comida: tiene caracteres que no se permiten.',
      [`${meal.id}.description`]: 'Indicaciones: tiene caracteres que no se permiten.',
    });
  });

  test('señala el nombre y las indicaciones que faltan', () => {
    const [dinner, breakfast] = form.meals;
    if (!dinner || !breakfast) throw new Error('Faltan comidas de prueba');
    const checked = checkDiet({
      ...form,
      name: '',
      meals: [{ ...dinner, name: ' ', description: '' }, breakfast],
    });
    if (checked.ok) throw new Error('Debió fallar');
    expect(Object.keys(checked.errors)).toEqual([
      'name',
      `${DINNER_ID}.name`,
      `${DINNER_ID}.description`,
    ]);
  });

  test('entiende la hora escrita de varias formas y rechaza la que no existe', () => {
    expect(['7', '730', '7:30', '19.15', '0000'].map(readClock)).toEqual([
      '07:00',
      '07:30',
      '07:30',
      '19:15',
      '00:00',
    ]);
    expect(['24:00', '12:60', '7:3', 'tarde', ''].map(readClock)).toEqual(Array(5).fill(null));
    const [dinner] = form.meals;
    if (!dinner) throw new Error('Faltan comidas de prueba');
    const checked = checkDiet({ ...form, meals: [{ ...dinner, time: '25:00' }] });
    expect(checked.ok ? [] : Object.keys(checked.errors)).toEqual([`${DINNER_ID}.time`]);
  });

  test('muestra las comidas de un día en orden de hora', () => {
    expect(mealsOnWeekday(form.meals, 1).map(({ name }) => name)).toEqual(['Desayuno', 'Cena']);
    expect(mealsOnWeekday(form.meals, 2).map(({ name }) => name)).toEqual(['Desayuno']);
  });

  test('duplica, mueve, quita y deshace', () => {
    expect(duplicateMeal(form, DINNER_ID).meals[1]?.name).toBe('Cena (copia)');
    expect(moveMeal(form, 0, 1).meals[1]?.id).toBe(DINNER_ID);
    const removed = removeMeal(form, DINNER_ID);
    expect(removed && restoreMeal(removed.form, removed.removal)).toEqual(form);
  });

  test('no pasa del máximo de comidas', () => {
    let full = form;
    for (let count = 0; count < PROGRAM_LIMITS.meals + 5; count += 1) full = addMeal(full);
    expect(full.meals).toHaveLength(PROGRAM_LIMITS.meals);
  });
});

describe('plantillas', () => {
  test('resume la dieta y sus días', () => {
    expect(programSummary(diet)).toBe('2 comidas');
    expect(programLines(diet)[0]).toMatchObject({ name: 'Cena', detail: '19:00' });
    expect(usedWeekdays(diet)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test('las copias de un cliente no aparecen como plantillas', () => {
    expect(templatesOf([diet, { ...diet, id: 2, contactId: 8 }], 'diet')).toEqual([diet]);
    expect(templatesOf([diet], 'routine')).toEqual([]);
  });
});
