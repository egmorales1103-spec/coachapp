import type { Program } from '../../../../shared/platform/coach-ipc';
import type { ProgramKind } from '../../../../shared/platform/programs';
import { mealCountLabel } from '../diets/diet-view';
import { exerciseCountLabel, workedGroups } from '../routines/routine-view';
import { countLabel } from '../shared/form-view';

export type KindTexts = {
  title: string;
  create: string;
  emptyTitle: string;
  emptyDescription: string;
  loadError: string;
  archiveTitle: string;
  assigned: string;
  backLabel: string;
};

export const KIND_TEXTS: Record<ProgramKind, KindTexts> = {
  routine: {
    title: 'Rutinas',
    create: 'Crear rutina',
    emptyTitle: 'Todavía no hay rutinas',
    emptyDescription:
      'Armá una plantilla por días con los ejercicios de la biblioteca y reutilizala las veces que querás.',
    loadError: 'No se pudieron cargar las rutinas.',
    archiveTitle: '¿Archivar esta rutina?',
    assigned: 'Rutina asignada',
    backLabel: 'Volver a rutinas',
  },
  diet: {
    title: 'Dietas',
    create: 'Crear dieta',
    emptyTitle: 'Todavía no hay dietas',
    emptyDescription:
      'Escribí las comidas con tus propias palabras y reutilizá la plantilla las veces que querás.',
    loadError: 'No se pudieron cargar las dietas.',
    archiveTitle: '¿Archivar esta dieta?',
    assigned: 'Dieta asignada',
    backLabel: 'Volver a dietas',
  },
};

export const PROGRAMS_UNEXPECTED_MESSAGE = 'Todo sigue guardado en tu computadora. Probá de nuevo.';
export const PROGRAM_SAVE_UNEXPECTED_MESSAGE = 'No se pudo guardar. Intentá de nuevo.';
export const PROGRAM_ACTION_UNEXPECTED_MESSAGE =
  'No se pudo completar la acción. Intentá de nuevo.';

const WHOLE_WEEK = [1, 2, 3, 4, 5, 6, 7];

export const templateCountLabel = (count: number): string =>
  count === 0 ? 'Sin plantillas' : countLabel(count, 'plantilla', 'plantillas');

export const templatesOf = (programs: readonly Program[], kind: ProgramKind): Program[] =>
  programs.filter((program) => program.kind === kind && program.contactId === null);

export function usedWeekdays(program: Program): number[] {
  if (program.kind === 'routine') {
    return [...new Set(program.body.days.flatMap((day) => day.weekdays))].sort();
  }
  const { meals } = program.body;
  if (meals.some((meal) => meal.weekdays.length === 0)) return WHOLE_WEEK;
  return [...new Set(meals.flatMap((meal) => meal.weekdays))].sort();
}

export type ProgramLine = { id: string; name: string; detail: string };

export const programLines = (program: Program): ProgramLine[] =>
  program.kind === 'routine'
    ? program.body.days.map((day) => ({
        id: day.id,
        name: day.name,
        detail: exerciseCountLabel(day.exercises.length),
      }))
    : program.body.meals.map((meal) => ({
        id: meal.id,
        name: meal.name,
        detail: meal.time ?? 'Sin hora',
      }));

export function programSummary(program: Program): string {
  if (program.kind === 'diet') return mealCountLabel(program.body.meals.length);
  const { days } = program.body;
  const exercises = days.reduce((total, day) => total + day.exercises.length, 0);
  return `${countLabel(days.length, 'día', 'días')} · ${exerciseCountLabel(exercises)}`;
}

export const programGroups = (program: Program): string[] =>
  program.kind === 'routine'
    ? workedGroups(
        program.body.days.flatMap((day) => day.exercises.map(({ exerciseId }) => exerciseId)),
      )
    : [];
