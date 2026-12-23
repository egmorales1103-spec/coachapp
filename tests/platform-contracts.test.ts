import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  encodeInvitationCode,
  formatInvitationCode,
  invitationLink,
  parseInvitationCode,
} from '../src/shared/platform/access';
import { parseClientEvent, parseEventBatch } from '../src/shared/platform/client-events';
import { EXERCISES, filterExercises } from '../src/shared/platform/exercises';
import { isClientAccessEnabled } from '../src/shared/platform/feature';
import { findMuscle, MUSCLES } from '../src/shared/platform/muscles';
import {
  appliesOn,
  parseProgramDraft,
  publishableProblem,
  weekdayOf,
} from '../src/shared/platform/programs';
import { parseVersionedSnapshot } from '../src/shared/platform/snapshot';

const NOW = '2026-12-23T12:00:00.000Z';

const entry = (changes: object = {}) => ({
  id: randomUUID(),
  exerciseId: 'sentadilla-barra',
  sets: 4,
  repsMin: 8,
  repsMax: 10,
  restSeconds: 90,
  loadHint: '40 kg',
  note: '',
  ...changes,
});

const routine = (changes: object = {}) => ({
  kind: 'routine',
  name: 'Fuerza ficticia',
  body: { days: [{ id: randomUUID(), name: 'Día A', weekdays: [3, 1], exercises: [entry()] }] },
  ...changes,
});

const meal = (changes: object = {}) => ({
  id: randomUUID(),
  name: 'Desayuno',
  time: '07:00',
  weekdays: [],
  description: 'Gallo pinto\nHuevos',
  ...changes,
});

const snapshot = (changes: object = {}) => ({
  revision: 3,
  snapshot: {
    schema: 1,
    clientName: 'Gabriela Ficticia',
    coachName: 'Coach Ficticio',
    publishedAt: NOW,
    routines: [{ id: randomUUID(), name: 'Fuerza', body: routine().body }],
    diet: null,
    plans: [{ id: 1, name: 'Mensual', priceCents: 2_500_000, currency: 'CRC' }],
    memberships: [],
    charges: [],
    ...changes,
  },
});

const workout = (changes: object = {}) => ({
  type: 'workout',
  id: randomUUID(),
  routineId: randomUUID(),
  routineName: 'Fuerza',
  dayId: randomUUID(),
  dayName: 'Día A',
  performedOn: '2026-12-23',
  startedAt: '2026-12-23T11:00:00.000Z',
  finishedAt: NOW,
  plannedSets: 4,
  sets: [
    {
      entryId: randomUUID(),
      exerciseId: 'sentadilla-barra',
      setNumber: 1,
      reps: 10,
      loadGrams: 40_000,
      doneAt: NOW,
    },
  ],
  ...changes,
});

const codeOf = (result: { ok: boolean; errors?: { code: string }[] }) => result.errors?.[0]?.code;

describe('biblioteca de ejercicios', () => {
  it('cada músculo tiene al menos un ejercicio y cada ejercicio usa músculos conocidos', () => {
    for (const { id } of MUSCLES) expect(filterExercises({ muscle: id }), id).not.toEqual([]);
    for (const exercise of EXERCISES) {
      const muscles = [...exercise.primary, ...exercise.secondary];
      expect(muscles.every(findMuscle), exercise.id).toBe(true);
      expect(new Set(muscles).size, exercise.id).toBe(muscles.length);
      expect(exercise.steps.length).toBeGreaterThan(2);
      expect(exercise.mistakes.length).toBeGreaterThan(1);
    }
    expect(new Set(EXERCISES.map(({ id }) => id)).size).toBe(EXERCISES.length);
  });

  it('filtra por músculo, equipo y nivel, con los principales primero', () => {
    const forGlutes = filterExercises({ muscle: 'gluteus-maximus', equipment: 'barbell' });
    expect(forGlutes.map(({ id }) => id)).toContain('hip-thrust');
    const triceps = filterExercises({ muscle: 'triceps-brachii' });
    expect(triceps[0]?.id).toBe('press-frances');
    expect(filterExercises({ muscle: 'latissimus-dorsi', level: 'beginner' })).toEqual([]);
  });
});

describe('rutinas y dietas', () => {
  it('acepta una rutina, ordena los días de la semana y descarta campos ajenos', () => {
    const result = parseProgramDraft({ ...routine(), internalNote: 'no debe pasar' });
    expect(result.ok).toBe(true);
    if (!result.ok || result.value.kind !== 'routine') return;
    expect(result.value.body.days[0]?.weekdays).toEqual([1, 3]);
    expect(JSON.stringify(result.value)).not.toContain('no debe pasar');
  });

  it.each([
    ['sin nombre', { name: ' ' }, 'text-empty'],
    ['tipo desconocido', { kind: 'medical' }, 'program-kind-invalid'],
    ['sin cuerpo', { body: null }, 'not-object'],
    ['con huecos en la lista', { body: { days: new Array(3) } }, 'not-object'],
    ['con texto que cambia de dirección', { name: 'Fuerza \u202eazreuF' }, 'text-invalid'],
    [
      'ejercicio desconocido',
      {
        body: {
          days: [
            { id: randomUUID(), name: 'A', weekdays: [], exercises: [entry({ exerciseId: 'x' })] },
          ],
        },
      },
      'exercise-unknown',
    ],
    [
      'repeticiones al revés',
      {
        body: {
          days: [
            { id: randomUUID(), name: 'A', weekdays: [], exercises: [entry({ repsMin: 12 })] },
          ],
        },
      },
      'reps-order',
    ],
    [
      'series con decimales',
      {
        body: {
          days: [{ id: randomUUID(), name: 'A', weekdays: [], exercises: [entry({ sets: 1.5 })] }],
        },
      },
      'number-invalid',
    ],
  ])('rechaza una rutina %s', (_name, changes, code) => {
    expect(codeOf(parseProgramDraft(routine(changes)))).toBe(code);
  });

  it('acepta una dieta con saltos de línea y rechaza una hora imposible', () => {
    const diet = (time: string) => ({
      kind: 'diet',
      name: 'Plan ficticio',
      body: { guidance: '', meals: [meal({ time })] },
    });
    const accepted = parseProgramDraft(diet('07:00'));
    expect(accepted.ok).toBe(true);
    if (accepted.ok && accepted.value.kind === 'diet') {
      expect(accepted.value.body.meals[0]?.description).toBe('Gallo pinto\nHuevos');
    }
    expect(codeOf(parseProgramDraft(diet('24:10')))).toBe('time-invalid');
  });

  it('dice qué falta para publicar', () => {
    expect(publishableProblem({ kind: 'routine', body: { days: [] } })).toMatch('día');
    expect(publishableProblem({ kind: 'diet', body: { guidance: '', meals: [] } })).toMatch(
      'comida',
    );
  });

  it('ubica cada fecha en su día de la semana', () => {
    expect(weekdayOf('2026-12-23')).toBe(3);
    expect(weekdayOf('2026-12-27')).toBe(7);
    expect(appliesOn([], '2026-12-23')).toBe(true);
    expect(appliesOn([1], '2026-12-23')).toBe(false);
  });
});

describe('invitaciones', () => {
  it('genera códigos que se leen igual con minúsculas, espacios y letras parecidas', () => {
    const code = encodeInvitationCode(randomBytes(16));
    const typed = formatInvitationCode(code)
      .toLowerCase()
      .replaceAll('0', 'o')
      .replaceAll('1', 'l');
    const accepted = { ok: true, value: code };
    expect(parseInvitationCode(` ${typed} `)).toEqual(accepted);
    expect(parseInvitationCode(`\u200b${typed.replaceAll('-', '–')}.`)).toEqual(accepted);
    expect(parseInvitationCode(invitationLink('https://ejemplo.test', code))).toEqual(accepted);
  });

  it.each([undefined, 12, '', 'ABC', 'U'.repeat(16), 'A'.repeat(1000)])('rechaza %s', (input) => {
    expect(codeOf(parseInvitationCode(input))).toBe('code-invalid');
  });

  it('lleva el código en el fragmento, que el navegador no envía al servidor', () => {
    const url = new URL(invitationLink('https://ejemplo.test', 'ABCD1234ABCD1234'));
    expect(url.search).toBe('');
    expect(url.hash).toBe('#codigo=ABCD-1234-ABCD-1234');
  });
});

describe('publicación', () => {
  it('acepta una publicación completa y descarta lo que el cliente no debe ver', () => {
    const result = parseVersionedSnapshot(
      snapshot({ phone: '1000 0007', stage: 'cliente', followUps: ['nota interna'] }),
    );
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/1000 0007|nota interna|stage/);
  });

  it.each([
    ['otra versión', { schema: 2 }, 'schema-unsupported'],
    ['demasiadas rutinas', { routines: Array.from({ length: 6 }) }, 'list-too-long'],
    [
      'un precio negativo',
      { plans: [{ id: 1, name: 'X', priceCents: -1, currency: 'CRC' }] },
      'money-invalid',
    ],
    ['una hora inventada', { publishedAt: 'ayer' }, 'instant-invalid'],
    [
      'un cobro sin su membresía',
      {
        charges: [
          {
            id: 1,
            membershipId: 9,
            dueOn: '2026-12-23',
            amountCents: 100,
            currency: 'CRC',
            paidOn: null,
          },
        ],
      },
      'charge-orphan',
    ],
  ])('rechaza %s', (_name, changes, code) => {
    expect(codeOf(parseVersionedSnapshot(snapshot(changes)))).toBe(code);
  });
});

describe('registros del cliente', () => {
  it('acepta un entrenamiento, una comida, un pedido de plan y una solicitud de borrado', () => {
    const events = [
      workout(),
      {
        type: 'meal-check',
        id: randomUUID(),
        dietId: randomUUID(),
        mealId: randomUUID(),
        mealName: 'Almuerzo',
        checkedOn: '2026-12-23',
        isDone: true,
        changedAt: NOW,
      },
      { type: 'plan-request', id: randomUUID(), planId: 1, planName: 'Mensual', requestedAt: NOW },
      { type: 'deletion-request', id: randomUUID(), requestedAt: NOW },
    ];
    const result = parseEventBatch({ events });
    expect(result).toEqual({ ok: true, value: events });
  });

  it('rechaza series repetidas, un final antes del inicio y tipos desconocidos', () => {
    const [set] = workout().sets;
    expect(codeOf(parseClientEvent(workout({ sets: [set, set] })))).toBe('id-repeated');
    expect(codeOf(parseClientEvent(workout({ startedAt: '2026-12-23T13:00:00.000Z' })))).toBe(
      'workout-order',
    );
    expect(codeOf(parseClientEvent({ type: 'weight', id: randomUUID() }))).toBe('event-unknown');
    expect(codeOf(parseEventBatch({ events: Array.from({ length: 51 }) }))).toBe('list-too-long');
  });
});

describe('encendido del acceso de clientes', () => {
  it('está apagado por defecto y nunca se enciende en la app empaquetada', () => {
    const env = { COACHDESK_ACCESO_CLIENTES: '1' };
    expect(isClientAccessEnabled({ isPackaged: false, env: {} })).toBe(false);
    expect(isClientAccessEnabled({ isPackaged: false, env })).toBe(true);
    expect(isClientAccessEnabled({ isPackaged: true, env })).toBe(false);
  });
});
