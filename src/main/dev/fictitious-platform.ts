import { createHash } from 'node:crypto';
import type { ClientAccessSignal } from '../../shared/platform/feature';
import type { ProgramDraft, RoutineExercise } from '../../shared/platform/programs';
import type { Result } from '../../shared/result';
import { payChargeHandler } from '../charges/handlers';
import type { AppDatabase } from '../db/open';
import { inviteClientHandler, setBillingSharedHandler } from '../platform/access';
import { createPlatformContext, type PlatformContext } from '../platform/context';
import { assignProgramHandler, createProgramHandler } from '../platform/programs';
import { publishClientHandler } from '../platform/publication';
import { renameCoachHandler } from '../platform/service';

const FICTITIOUS_COACH = 'Valeria Ficticia';
const EVERY_DAY: number[] = [];
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKEND = [6, 7];

type ExerciseLine = [
  exerciseId: string,
  sets: number,
  repsMin: number,
  repsMax: number,
  restSeconds: number,
  loadHint: string,
  note?: string,
];

interface FictitiousDay {
  name: string;
  weekdays: number[];
  exercises: ExerciseLine[];
}

interface FictitiousMeal {
  name: string;
  time: string;
  weekdays: number[];
  description: string;
}

const ROUTINES = {
  strength: {
    name: 'Fuerza en gimnasio, 3 días',
    days: [
      {
        name: 'Piernas y glúteos',
        weekdays: [1, 4],
        exercises: [
          ['sentadilla-barra', 4, 6, 8, 120, '40 kg', 'Bajá controlado y sin rebotar.'],
          ['peso-muerto-rumano', 3, 8, 10, 120, '35 kg'],
          ['hip-thrust', 3, 10, 12, 90, '50 kg', 'Sostené un segundo arriba.'],
          ['elevacion-talones', 3, 12, 15, 60, 'Peso corporal'],
        ],
      },
      {
        name: 'Pecho, hombros y tríceps',
        weekdays: [2, 5],
        exercises: [
          ['press-banca', 4, 6, 8, 120, '30 kg'],
          ['press-hombros-mancuernas', 3, 8, 10, 90, '8 kg por mano'],
          ['elevacion-lateral', 3, 12, 15, 60, '4 kg por mano'],
          ['press-frances', 3, 10, 12, 60, '15 kg'],
        ],
      },
      {
        name: 'Espalda, bíceps y abdomen',
        weekdays: [3, 6, 7],
        exercises: [
          ['remo-barra', 4, 8, 10, 90, '30 kg', 'Espalda recta durante toda la serie.'],
          ['dominada', 3, 3, 6, 120, 'Peso corporal'],
          ['curl-mancuernas', 3, 10, 12, 60, '7 kg por mano'],
          ['abdominal-crunch', 3, 15, 20, 45, 'Peso corporal'],
        ],
      },
    ],
  },
  dumbbells: {
    name: 'Mancuernas en casa, 2 días',
    days: [
      {
        name: 'Parte de abajo',
        weekdays: [1, 3, 5, 7],
        exercises: [
          ['zancada', 3, 8, 10, 75, '10 kg por mano', 'Contá las repeticiones de cada pierna.'],
          ['elevacion-talones', 4, 12, 15, 45, '10 kg por mano'],
          ['abdominal-crunch', 3, 12, 15, 45, 'Peso corporal'],
        ],
      },
      {
        name: 'Parte de arriba',
        weekdays: [2, 4, 6],
        exercises: [
          ['flexion', 4, 8, 12, 75, 'Peso corporal'],
          ['press-hombros-mancuernas', 3, 8, 10, 90, '12 kg por mano'],
          ['curl-mancuernas', 3, 10, 12, 60, '10 kg por mano'],
          ['elevacion-lateral', 3, 12, 15, 60, '5 kg por mano'],
        ],
      },
    ],
  },
  start: {
    name: 'Primeras semanas sin equipo',
    days: [
      {
        name: 'Cuerpo completo',
        weekdays: [1, 3, 5],
        exercises: [
          ['flexion', 3, 5, 8, 90, 'Peso corporal', 'Podés apoyar las rodillas.'],
          ['abdominal-crunch', 3, 10, 12, 60, 'Peso corporal'],
          ['elevacion-talones', 3, 12, 15, 60, 'Peso corporal'],
        ],
      },
    ],
  },
} satisfies Record<string, { name: string; days: FictitiousDay[] }>;

const DIETS = {
  casado: {
    name: 'Semana tica tradicional',
    guidance: 'Tomá agua durante el día. Si un alimento no te gusta, escribime y lo cambiamos.',
    meals: [
      {
        name: 'Desayuno',
        time: '06:30',
        weekdays: EVERY_DAY,
        description: 'Gallo pinto, 2 huevos revueltos y 1 tortilla.\nCafé o agua.',
      },
      {
        name: 'Merienda de la mañana',
        time: '09:30',
        weekdays: EVERY_DAY,
        description: '1 banano y un puñado de maní.',
      },
      {
        name: 'Almuerzo',
        time: '12:30',
        weekdays: WEEKDAYS,
        description: 'Casado con arroz, frijoles, pollo a la plancha, ensalada y plátano maduro.',
      },
      {
        name: 'Almuerzo',
        time: '13:00',
        weekdays: WEEKEND,
        description: 'Olla de carne con verduras y arroz blanco.',
      },
      {
        name: 'Cena',
        time: '19:00',
        weekdays: EVERY_DAY,
        description: 'Tortillas con queso, picadillo de chayote y ensalada.',
      },
    ],
  },
  fish: {
    name: 'Menú sencillo con pescado',
    guidance: 'Podés cambiar el orden de las comidas si entrenás temprano.',
    meals: [
      {
        name: 'Desayuno',
        time: '07:00',
        weekdays: EVERY_DAY,
        description: 'Avena con leche, papaya y canela.',
      },
      {
        name: 'Almuerzo',
        time: '12:00',
        weekdays: EVERY_DAY,
        description: 'Arroz, frijoles negros, filete de tilapia y ensalada de repollo.',
      },
      {
        name: 'Café de la tarde',
        time: '15:30',
        weekdays: EVERY_DAY,
        description: 'Yogur natural con piña y 2 galletas de avena.',
      },
      {
        name: 'Cena',
        time: '19:30',
        weekdays: EVERY_DAY,
        description: 'Sopa negra con huevo y 1 tortilla.',
      },
    ],
  },
} satisfies Record<string, { name: string; guidance: string; meals: FictitiousMeal[] }>;

const CLIENTS = [
  {
    name: 'Gabriela Ficticia Núñez',
    code: 'GABR1E1AF1CT1C1A',
    routine: 'strength',
    diet: 'casado',
  },
  {
    name: 'Hugo Ficticio Araya',
    code: 'HVG0F1CT1C10ARAY',
    routine: 'dumbbells',
    diet: 'fish',
  },
  {
    name: 'Karla Ficticia Brenes',
    code: 'KAR1AF1CT1C1ABRE',
    routine: 'start',
    diet: 'casado',
  },
] as const;

function createStableIds(): () => string {
  let count = 0;
  return () => {
    count += 1;
    const hash = createHash('sha256').update(`coachdesk-ficticio-${count}`).digest('hex');
    return hash.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  };
}

function toRoutineDraft(
  { name, days }: { name: string; days: FictitiousDay[] },
  createId: () => string,
): ProgramDraft {
  const toExercise = (line: ExerciseLine): RoutineExercise => {
    const [exerciseId, sets, repsMin, repsMax, restSeconds, loadHint, note = ''] = line;
    return { id: createId(), exerciseId, sets, repsMin, repsMax, restSeconds, loadHint, note };
  };
  return {
    kind: 'routine',
    name,
    body: {
      days: days.map((day) => ({
        id: createId(),
        name: day.name,
        weekdays: day.weekdays,
        exercises: day.exercises.map(toExercise),
      })),
    },
  };
}

function payChargesDueBefore(
  db: AppDatabase,
  contactId: number,
  today: string,
  onPaid: (result: Result<unknown>) => void,
): void {
  const charges = db
    .prepare<[number, string], { id: number; dueOn: string }>(
      `SELECT c.id, c.due_on AS dueOn FROM charges c
       JOIN memberships m ON m.id = c.membership_id
       WHERE m.contact_id = ? AND c.due_on <= ?
         AND c.paid_on IS NULL AND c.voided_on IS NULL
       ORDER BY c.due_on`,
    )
    .all(contactId, today);
  for (const { id, dueOn } of charges) {
    onPaid(payChargeHandler(db, { chargeId: id, paidOn: dueOn }, () => today));
  }
}

export interface FictitiousPlatformOptions {
  db: AppDatabase;
  signal: ClientAccessSignal;
  contactIds: ReadonlyMap<string, number>;
  loadDate: string;
  required: <T>(piece: string, result: Result<T>) => T;
}

type Required = FictitiousPlatformOptions['required'];

function createTemplates<Name extends string>(
  context: PlatformContext,
  drafts: Record<Name, ProgramDraft>,
  required: Required,
): Record<Name, number> {
  const ids = {} as Record<Name, number>;
  for (const key in drafts) {
    const draft = drafts[key];
    ids[key] = required(
      `crear la plantilla ${draft.name}`,
      createProgramHandler(context, draft),
    ).id;
  }
  return ids;
}

export function loadFictitiousPlatform({
  db,
  signal,
  contactIds,
  loadDate,
  required,
}: FictitiousPlatformOptions): void {
  const createId = createStableIds();
  const context = createPlatformContext(db, signal, { createId });
  required('nombrar al coach', renameCoachHandler(context, { name: FICTITIOUS_COACH }));
  const routineIds = createTemplates(
    context,
    {
      strength: toRoutineDraft(ROUTINES.strength, createId),
      dumbbells: toRoutineDraft(ROUTINES.dumbbells, createId),
      start: toRoutineDraft(ROUTINES.start, createId),
    },
    required,
  );
  const toDiet = ({ name, guidance, meals }: (typeof DIETS)[keyof typeof DIETS]): ProgramDraft => ({
    kind: 'diet',
    name,
    body: { guidance, meals: meals.map((meal) => ({ id: createId(), ...meal })) },
  });
  const dietIds = createTemplates(
    context,
    { casado: toDiet(DIETS.casado), fish: toDiet(DIETS.fish) },
    required,
  );
  if (!context.isEnabled) return;
  for (const client of CLIENTS) {
    const contactId = contactIds.get(client.name);
    if (contactId === undefined) throw new Error(`Falta el contacto ficticio ${client.name}`);
    const piece = (action: string) => `${action} de ${client.name}`;
    const assign = (id: number) => assignProgramHandler(context, { id, contactId });
    payChargesDueBefore(db, contactId, loadDate, (result) =>
      required(piece('registrar un pago'), result),
    );
    required(piece('asignar la rutina'), assign(routineIds[client.routine]));
    required(piece('asignar la dieta'), assign(dietIds[client.diet]));
    required(
      piece('compartir los cobros'),
      setBillingSharedHandler(context, { contactId, isShared: true }),
    );
    required(piece('publicar el espacio'), publishClientHandler(context, { contactId }));
    required(
      piece('crear la invitación'),
      inviteClientHandler({ ...context, createCode: () => client.code }, { contactId }),
    );
  }
}
