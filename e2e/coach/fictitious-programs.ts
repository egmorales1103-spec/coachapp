import type { Program } from '../../src/shared/platform/coach-ipc';
import type { DietBody, RoutineBody, RoutineExercise } from '../../src/shared/platform/programs';

const newId = () => crypto.randomUUID();

type Entry = [
  exerciseId: string,
  sets: number,
  repsMin: number,
  repsMax: number,
  restSeconds: number,
  loadHint?: string,
  note?: string,
];

const entry = ([
  exerciseId,
  sets,
  repsMin,
  repsMax,
  restSeconds,
  loadHint = '',
  note = '',
]: Entry): RoutineExercise => ({
  id: newId(),
  exerciseId,
  sets,
  repsMin,
  repsMax,
  restSeconds,
  loadHint,
  note,
});

const day = (name: string, weekdays: number[], entries: Entry[]) => ({
  id: newId(),
  name,
  weekdays,
  exercises: entries.map(entry),
});

const meal = (name: string, time: string | null, weekdays: number[], description: string) => ({
  id: newId(),
  name,
  time,
  weekdays,
  description,
});

export const upperLowerBody = (): RoutineBody => ({
  days: [
    day(
      'Pierna y glúteo',
      [1, 4],
      [
        ['sentadilla-barra', 4, 6, 8, 150, '60 kg', 'Pausa de un segundo abajo.'],
        ['peso-muerto-rumano', 3, 8, 10, 120, '50 kg'],
        ['hip-thrust', 3, 10, 12, 90, '70 kg'],
        ['zancada', 3, 10, 10, 60, 'Mancuernas de 10 kg'],
        ['elevacion-talones', 4, 12, 15, 45],
      ],
    ),
    day(
      'Empuje',
      [2],
      [
        ['press-banca', 4, 6, 8, 120, '40 kg'],
        ['press-hombros-mancuernas', 3, 8, 10, 90],
        ['elevacion-lateral', 3, 12, 15, 45, '', 'Subí hasta la altura del hombro.'],
        ['press-frances', 3, 10, 12, 60],
      ],
    ),
    day(
      'Tirón',
      [5],
      [
        ['dominada', 4, 5, 8, 120, 'Con banda si hace falta'],
        ['remo-barra', 4, 8, 10, 90, '35 kg'],
        ['curl-mancuernas', 3, 10, 12, 60],
        ['abdominal-crunch', 3, 15, 20, 45],
      ],
    ),
  ],
});

const wholeBody = (): RoutineBody => ({
  days: ['Día A', 'Día B'].map((name, index) =>
    day(name, index === 0 ? [1, 5] : [3], [
      ['sentadilla-barra', 3, 8, 10, 120],
      ['flexion', 3, 8, 12, 60],
      ['remo-barra', 3, 8, 10, 90],
      ['abdominal-crunch', 3, 12, 15, 45],
    ]),
  ),
});

const homeBody = (): RoutineBody => ({
  days: [
    day(
      'Circuito',
      [1, 3, 5],
      [
        ['flexion', 4, 8, 12, 45],
        ['zancada', 4, 10, 12, 45],
        ['abdominal-crunch', 4, 15, 20, 30],
      ],
    ),
    day('Movilidad', [6], []),
  ],
});

export const weekDiet = (): DietBody => ({
  guidance: 'Tomá agua durante el día.\nSi un día comés afuera, seguí con la próxima comida.',
  meals: [
    meal('Desayuno', '07:00', [], 'Gallo pinto con huevo\nFruta picada\nCafé sin azúcar'),
    meal('Merienda', '10:00', [1, 2, 3, 4, 5], 'Yogur natural con granola'),
    meal(
      'Almuerzo',
      '12:30',
      [],
      'Casado con pollo a la plancha\nEnsalada grande\nArroz y frijoles',
    ),
    meal('Cena', '19:00', [], 'Sopa de verduras o ensalada con atún'),
    meal('Después de entrenar', null, [1, 2, 4, 5], 'Banano con mantequilla de maní'),
  ],
});

export const daysAgo = (days: number, hour = 9, minute = 0): string => {
  const moment = new Date();
  moment.setDate(moment.getDate() - days);
  moment.setHours(hour, minute, 0, 0);
  return moment.toISOString();
};

type ProgramSeed = Pick<Program, 'id' | 'name' | 'contactId'> & { updatedAt: string };

const routine = (seed: ProgramSeed, body: RoutineBody): Program => ({
  ...seed,
  uid: newId(),
  kind: 'routine',
  body,
});

const diet = (seed: ProgramSeed, body: DietBody): Program => ({
  ...seed,
  uid: newId(),
  kind: 'diet',
  body,
});

export const fictitiousPrograms = (): Program[] => [
  routine(
    { id: 1, name: 'Torso y pierna, 4 días', contactId: null, updatedAt: daysAgo(1) },
    upperLowerBody(),
  ),
  routine(
    { id: 2, name: 'Cuerpo completo para empezar', contactId: null, updatedAt: daysAgo(6) },
    wholeBody(),
  ),
  routine(
    { id: 3, name: 'En casa sin equipo', contactId: null, updatedAt: daysAgo(20) },
    homeBody(),
  ),
  diet({ id: 4, name: 'Semana laboral', contactId: null, updatedAt: daysAgo(3) }, weekDiet()),
  diet(
    { id: 5, name: 'Fin de semana', contactId: null, updatedAt: daysAgo(12) },
    {
      guidance: '',
      meals: [
        meal('Desayuno tarde', '09:00', [6, 7], 'Tortilla con queso y fruta'),
        meal('Almuerzo en familia', '13:00', [6, 7], 'Lo que haya, sin repetir'),
      ],
    },
  ),
  routine(
    { id: 6, name: 'Fuerza de diciembre', contactId: 1, updatedAt: daysAgo(0, 0, 5) },
    upperLowerBody(),
  ),
  diet({ id: 7, name: 'Semana laboral', contactId: 1, updatedAt: daysAgo(3) }, weekDiet()),
];
