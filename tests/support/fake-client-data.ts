import type { ClientEvent, LoggedSet } from '../../src/shared/platform/client-events';
import { type RoutineExercise, weekdayOf } from '../../src/shared/platform/programs';
import type { VersionedSnapshot } from '../../src/shared/platform/snapshot';
import { addDays, type IsoDate, makeDate } from '../../src/shared/rules/date';

const DAY_MS = 86_400_000;

export const fakeId = (number: number): string =>
  `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

export const dateOf = (instant: Date): IsoDate =>
  makeDate(instant.getFullYear(), instant.getMonth() + 1, instant.getDate());

const exercise = (
  number: number,
  exerciseId: string,
  changes: Partial<RoutineExercise> = {},
): RoutineExercise => ({
  id: fakeId(number),
  exerciseId,
  sets: 3,
  repsMin: 10,
  repsMax: 12,
  restSeconds: 60,
  loadHint: '',
  note: '',
  ...changes,
});

export const LEG_DAY_EXERCISES: RoutineExercise[] = [
  exercise(101, 'sentadilla-barra', {
    sets: 4,
    repsMin: 8,
    repsMax: 10,
    restSeconds: 120,
    loadHint: 'Empezá con 40 kg',
    note: 'Bajá en tres segundos. Si perdés la postura, quitá peso.',
  }),
  exercise(102, 'peso-muerto-rumano', { restSeconds: 90, loadHint: '30 a 35 kg' }),
  exercise(103, 'hip-thrust', {
    repsMin: 12,
    repsMax: 12,
    restSeconds: 90,
    note: 'Pausa de un segundo arriba.',
  }),
  exercise(104, 'zancada', { repsMin: 10, repsMax: 10, note: 'Diez por pierna.' }),
  exercise(105, 'elevacion-talones', { repsMin: 15, repsMax: 20, restSeconds: 45 }),
];

const PUSH_DAY_EXERCISES: RoutineExercise[] = [
  exercise(201, 'press-banca', {
    sets: 4,
    repsMin: 6,
    repsMax: 8,
    restSeconds: 120,
    loadHint: '30 kg',
  }),
  exercise(202, 'press-hombros-mancuernas', { restSeconds: 90 }),
  exercise(203, 'elevacion-lateral', { repsMin: 12, repsMax: 15 }),
  exercise(204, 'press-frances'),
  exercise(205, 'flexion', { note: 'Hasta que te queden dos en el tanque.' }),
];

const PULL_DAY_EXERCISES: RoutineExercise[] = [
  exercise(301, 'dominada', { sets: 4, repsMin: 3, repsMax: 6, restSeconds: 120 }),
  exercise(302, 'remo-barra', { sets: 4, repsMin: 8, repsMax: 10, restSeconds: 90 }),
  exercise(303, 'curl-mancuernas'),
  exercise(304, 'abdominal-crunch', { repsMin: 15, repsMax: 20, restSeconds: 45 }),
];

const weekdayAfter = (today: IsoDate, days: number): number => weekdayOf(addDays(today, days));

function chargesFor(today: IsoDate): VersionedSnapshot['snapshot']['charges'] {
  return [-10, -41, -71, -102, -132, -163].map((offset, index) => ({
    id: 60 - index,
    membershipId: 7,
    dueOn: addDays(today, offset),
    amountCents: 2_500_000,
    currency: 'CRC' as const,
    paidOn: index === 0 ? null : addDays(today, offset - 1),
  }));
}

export interface FakeDataOptions {
  now: Date;
  trainsToday?: boolean;
  clientName?: string;
  idOffset?: number;
}

export function fakeSnapshot({
  now,
  trainsToday = true,
  clientName = 'Gabriela Ficticia Núñez',
  idOffset = 0,
}: FakeDataOptions): VersionedSnapshot {
  const today = dateOf(now);
  const shift = trainsToday ? 0 : 1;
  const days = [
    { id: 11, name: 'Pierna y glúteo', offsets: [0, 5], exercises: LEG_DAY_EXERCISES },
    { id: 12, name: 'Empuje', offsets: [2], exercises: PUSH_DAY_EXERCISES },
    { id: 13, name: 'Jalón y abdomen', offsets: [3], exercises: PULL_DAY_EXERCISES },
  ];
  return {
    revision: 4,
    snapshot: {
      schema: 1,
      clientName,
      coachName: 'Andrés Ficticio Mora',
      publishedAt: new Date(now.getTime() - DAY_MS).toISOString(),
      routines: [
        {
          id: fakeId(1 + idOffset),
          name: 'Fuerza, bloque 2',
          body: {
            days: days.map(({ id, name, offsets, exercises }) => ({
              id: fakeId(id + idOffset),
              name,
              weekdays: offsets.map((offset) => weekdayAfter(today, offset + shift)).sort(),
              exercises,
            })),
          },
        },
        {
          id: fakeId(2 + idOffset),
          name: 'Para cuando viajés',
          body: {
            days: [
              {
                id: fakeId(14 + idOffset),
                name: 'Sin equipo',
                weekdays: [],
                exercises: [
                  exercise(401, 'flexion', { sets: 4 }),
                  exercise(402, 'abdominal-crunch', { sets: 4, repsMin: 15, repsMax: 20 }),
                ],
              },
            ],
          },
        },
      ],
      diet: {
        id: fakeId(3 + idOffset),
        name: 'Base, 2200 calorías',
        body: {
          guidance:
            'Tomá agua durante todo el día.\nSi un día comés afuera, buscá una proteína y una ensalada. No hay que compensar al día siguiente.',
          meals: [
            {
              id: fakeId(31),
              name: 'Desayuno',
              time: '06:30',
              weekdays: [],
              description:
                'Gallo pinto (1 taza)\n2 huevos revueltos\nMedio aguacate\nCafé sin azúcar',
            },
            {
              id: fakeId(32),
              name: 'Merienda de la mañana',
              time: '09:30',
              weekdays: [],
              description: 'Yogur griego natural con fresas',
            },
            {
              id: fakeId(33),
              name: 'Almuerzo',
              time: '12:30',
              weekdays: [],
              description:
                'Casado con pollo a la plancha\n\nArroz: 1 taza\nFrijoles: media taza\nEnsalada: la que querás',
            },
            {
              id: fakeId(34),
              name: 'Antes de entrenar',
              time: '16:30',
              weekdays: [weekdayOf(today)],
              description: 'Banano con mantequilla de maní',
            },
            {
              id: fakeId(35),
              name: 'Cena',
              time: '19:00',
              weekdays: [],
              description: 'Pescado o carne magra (150 g)\nVegetales salteados\nCamote (1 mediano)',
            },
          ],
        },
      },
      plans: [
        { id: 1, name: 'Mensual', priceCents: 2_500_000, currency: 'CRC' },
        { id: 2, name: 'Pareja', priceCents: 4_000_000, currency: 'CRC' },
        { id: 3, name: 'Presencial, 3 días', priceCents: 6_550_050, currency: 'CRC' },
      ],
      memberships: [
        {
          id: 7,
          planName: 'Mensual',
          priceCents: 2_500_000,
          currency: 'CRC',
          startOn: addDays(today, -163),
          dayOfMonth: 13,
          closedOn: null,
        },
      ],
      charges: chargesFor(today),
    },
  };
}

function loggedSets(entries: readonly RoutineExercise[], startsAt: number): LoggedSet[] {
  let elapsed = 0;
  return entries.flatMap((entry, index) =>
    Array.from({ length: entry.sets }, (_, set): LoggedSet => {
      elapsed += 45_000 + entry.restSeconds * 1000;
      return {
        entryId: entry.id,
        exerciseId: entry.exerciseId,
        setNumber: set + 1,
        reps: entry.repsMax - (set > 1 ? 1 : 0),
        loadGrams: index === 4 ? null : 40_000 - index * 5_000,
        doneAt: new Date(startsAt + elapsed).toISOString(),
      };
    }),
  );
}

export function fakeHistory({ now, idOffset = 0 }: FakeDataOptions): ClientEvent[] {
  const workout = (number: number, daysAgo: number, dayName: string, dayId: number) => {
    const startsAt = now.getTime() - daysAgo * DAY_MS;
    const entries = dayId === 11 ? LEG_DAY_EXERCISES : PUSH_DAY_EXERCISES;
    const sets = loggedSets(entries, startsAt);
    return {
      type: 'workout' as const,
      id: fakeId(number),
      routineId: fakeId(1 + idOffset),
      routineName: 'Fuerza, bloque 2',
      dayId: fakeId(dayId + idOffset),
      dayName,
      performedOn: dateOf(new Date(startsAt)),
      startedAt: new Date(startsAt).toISOString(),
      finishedAt: sets.at(-1)?.doneAt ?? new Date(startsAt).toISOString(),
      plannedSets: sets.length,
      sets,
    };
  };
  return [
    workout(901, 2, 'Pierna y glúteo', 11),
    workout(902, 5, 'Empuje', 12),
    workout(903, 7, 'Pierna y glúteo', 11),
    workout(904, 9, 'Empuje', 12),
    workout(905, 12, 'Pierna y glúteo', 11),
    {
      type: 'meal-check',
      id: fakeId(951),
      dietId: fakeId(3 + idOffset),
      mealId: fakeId(31),
      mealName: 'Desayuno',
      checkedOn: dateOf(now),
      isDone: true,
      changedAt: new Date(now.getTime() - 3_600_000).toISOString(),
    },
  ];
}
