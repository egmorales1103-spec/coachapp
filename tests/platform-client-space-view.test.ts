import { describe, expect, test } from 'vitest';
import { workoutsByDate } from '../src/renderer/src/platform/activity/activity-view';
import {
  accessView,
  invitationUpload,
  mealStrip,
  mealTotalLabel,
  pendingFirst,
  publishBlocker,
  publishView,
  workoutDetail,
  workoutSetsLabel,
  workoutShare,
} from '../src/renderer/src/platform/client/client-space-view';
import {
  isCoachNameMissing,
  serverChangeView,
  unknownAccessView,
} from '../src/renderer/src/platform/status/platform-alerts-view';
import { syncView } from '../src/renderer/src/platform/status/sync-view';
import {
  COACH_NAME_MISSING_MESSAGE,
  type PlanRequest,
  type PlatformStatus,
  type Program,
  type WorkoutResult,
} from '../src/shared/platform/coach-ipc';
import { makeDate } from '../src/shared/rules/date';

const NOW = new Date(2026, 11, 14, 10, 0);
const TODAY = makeDate(2026, 12, 14);
const HOUR_MS = 3_600_000;
const hoursFromNow = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS).toISOString();

const routine: Program = {
  id: 1,
  uid: 'rutina',
  contactId: 1,
  updatedAt: hoursFromNow(-1),
  kind: 'routine',
  name: 'Fuerza',
  body: {
    days: [
      {
        id: 'dia',
        name: 'Empuje',
        weekdays: [1],
        exercises: [
          {
            id: 'entrada',
            exerciseId: 'press-banca',
            sets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 90,
            loadHint: '40 kg',
            note: '',
          },
        ],
      },
    ],
  },
};

const loggedSet = (setNumber: number, reps: number, entryId = 'entrada') => ({
  entryId,
  exerciseId: 'press-banca',
  setNumber,
  reps,
  loadGrams: 32_500,
  doneAt: hoursFromNow(-2),
});

const workout: WorkoutResult = {
  uid: 'entrenamiento',
  contactId: 1,
  contactName: 'Cliente Ficticio',
  routineName: 'Fuerza',
  dayName: 'Empuje',
  performedOn: '2026-12-13',
  startedAt: hoursFromNow(-20),
  finishedAt: hoursFromNow(-19),
  plannedSets: 3,
  sets: [loggedSet(1, 10), loggedSet(2, 6)],
};

describe('acceso del cliente', () => {
  const invited = (hours: number) =>
    accessView({ access: 'invited', invitationExpiresAt: hoursFromNow(hours) }, NOW);

  test('distingue una invitación vigente de una vencida', () => {
    expect(invited(5)).toMatchObject({
      tag: 'Invitado',
      detail: 'El código vence hoy a las 15:00.',
    });
    expect(invited(-1).tag).toBe('Invitación vencida');
  });

  test('solo se revoca lo que existe', () => {
    const canRevoke = (access: 'not-invited' | 'active' | 'revoked') =>
      accessView({ access, invitationExpiresAt: null }, NOW).canRevoke;
    expect([canRevoke('not-invited'), canRevoke('active'), canRevoke('revoked')]).toEqual([
      false,
      true,
      false,
    ]);
  });

  test('avisa si la invitación no pudo subir', () => {
    const pending = { isUploaded: false };
    expect(invitationUpload({ isUploaded: true }, null)).toBe('uploaded');
    expect(invitationUpload(pending, { outcome: 'offline', pendingUploads: 1 })).toBe('offline');
    expect(invitationUpload(pending, { outcome: 'synced', pendingUploads: 1 })).toBe('uploading');
    expect(invitationUpload(pending, { outcome: 'synced', pendingUploads: 0 })).toBe('uploaded');
  });
});

describe('publicar', () => {
  const base = {
    publishedAt: hoursFromNow(-1),
    hasUnpublishedChanges: false,
    isUploaded: true,
  };

  test('dice en qué estado está lo publicado', () => {
    expect(publishView({ ...base, publishedAt: null }, NOW).state).toBe('nothing');
    expect(publishView({ ...base, hasUnpublishedChanges: true }, NOW).state).toBe('changes');
    expect(publishView({ ...base, isUploaded: false }, NOW).state).toBe('waiting');
    expect(publishView(base, NOW)).toMatchObject({
      state: 'published',
      title: 'Publicado hace 1 h',
    });
  });

  test('explica por qué todavía no se puede publicar', () => {
    const empty = { access: 'active', routines: [], diet: null, sharesBilling: false } as const;
    expect(publishBlocker({ ...empty, routines: [] })).toContain('Asignale');
    expect(publishBlocker({ ...empty, routines: [routine] })).toBeNull();
    expect(publishBlocker({ ...empty, routines: [routine], access: 'revoked' })).toContain(
      'invitarlo',
    );
  });
});

describe('cumplimiento', () => {
  test('compara cada serie con lo planeado y muestra las que faltaron', () => {
    const [exercise] = workoutDetail(workout, [routine]);
    expect(exercise?.planned).toBe('3 series de 8 a 10 · 40 kg');
    expect(exercise?.sets.map(({ outcome }) => outcome)).toEqual(['done', 'below', 'missing']);
    expect(exercise?.sets[0]?.description).toBe(
      'Serie 1: 10 repeticiones con 32,5 kg, como estaba planeado',
    );
  });

  test('si la rutina ya no está, muestra lo registrado sin comparar', () => {
    const [exercise] = workoutDetail(workout, []);
    expect(exercise).toMatchObject({ name: 'Press de banca', planned: null });
    expect(exercise?.sets.map(({ outcome }) => outcome)).toEqual(['done', 'done']);
  });

  test('resume las series y no divide entre cero', () => {
    expect(workoutSetsLabel(workout)).toBe('2 de 3 series');
    expect(workoutShare({ sets: [], plannedSets: 0 })).toBe(1);
  });

  test('la tira tiene catorce días y termina hoy', () => {
    const days = mealStrip([{ date: '2026-12-13', done: 2, planned: 4 }], TODAY);
    expect(days).toHaveLength(14);
    expect(days.at(-1)).toMatchObject({ isToday: true, letter: 'L', share: 0 });
    expect(days.at(-2)).toMatchObject({
      share: 0.5,
      description: 'Ayer: 2 de 4 comidas marcadas',
    });
    expect(mealTotalLabel(days)).toBe('2 de 4 comidas marcadas');
    expect(mealTotalLabel(mealStrip([], TODAY))).toBe('Sin comidas planeadas en estos días');
  });

  test('los pedidos sin atender van primero', () => {
    const request = (uid: string, resolvedAt: string | null): PlanRequest => ({
      uid,
      contactId: 1,
      contactName: 'Cliente Ficticio',
      planName: 'Mensual',
      requestedAt: hoursFromNow(-5),
      resolvedAt,
    });
    const sorted = pendingFirst([request('atendido', hoursFromNow(-1)), request('nuevo', null)]);
    expect(sorted.map(({ uid }) => uid)).toEqual(['nuevo', 'atendido']);
  });

  test('agrupa la actividad por día, lo más nuevo primero', () => {
    const older = { ...workout, uid: 'anterior', performedOn: '2026-12-10' };
    const groups = workoutsByDate([older, workout], TODAY);
    expect(groups.map(({ label }) => label)).toEqual(['Ayer', 'Jueves 10 dic']);
  });
});

describe('estado de sincronización', () => {
  const status: PlatformStatus = {
    isEnabled: true,
    serverUrl: 'http://127.0.0.1:4310',
    coachName: 'Coach Ficticio',
    pendingUploads: 0,
    lastSyncedAt: hoursFromNow(-1),
    outcome: 'synced',
    message: null,
    unknownAccesses: [],
    blockedServerChange: null,
  };

  test('sin internet no se presenta como error', () => {
    expect(syncView({ ...status, outcome: 'offline', pendingUploads: 1 }, null, NOW)).toMatchObject(
      {
        tone: 'waiting',
        title: 'Sin internet',
        detail: '1 cambio pendiente de subir',
      },
    );
  });

  test('distingue al día, pendiente, nunca y rechazado', () => {
    expect(syncView(status, null, NOW)).toMatchObject({
      tone: 'calm',
      detail: 'Revisado hace 1 h',
    });
    expect(syncView({ ...status, pendingUploads: 2 }, null, NOW).title).toBe(
      '2 cambios pendientes',
    );
    expect(syncView({ ...status, outcome: 'never' }, null, NOW).title).toBe('Sin sincronizar aún');
    expect(
      syncView({ ...status, outcome: 'rejected', message: 'Clave vencida.' }, null, NOW),
    ).toMatchObject({ tone: 'problem', detail: 'Clave vencida.' });
    expect(
      syncView({ ...status, message: 'Una persona ya no tenía acceso.' }, null, NOW),
    ).toMatchObject({ tone: 'problem', detail: 'Una persona ya no tenía acceso.' });
  });

  test('un cambio de servidor en pausa va antes que cualquier otro estado', () => {
    const blockedServerChange = {
      previousUrl: 'http://127.0.0.1:4000',
      pendingRemovals: 0,
      currentAccesses: 1,
    };
    expect(syncView({ ...status, outcome: 'rejected', blockedServerChange }, null, NOW).title).toBe(
      'Sincronización en pausa',
    );
    const view = serverChangeView(blockedServerChange);
    expect(view.detail).toContain('Accesos vigentes ahí: 1. Retiros sin enviar: 0.');
    expect(view.effects[0]).toContain('siguen vigentes ahí');
  });

  test('si falta el nombre del coach lo dice corto', () => {
    const nameless: PlatformStatus = {
      ...status,
      outcome: 'rejected',
      message: COACH_NAME_MISSING_MESSAGE,
    };
    expect(isCoachNameMissing(nameless)).toBe(true);
    expect(syncView(nameless, null, NOW).detail).toBe('Falta tu nombre de coach');
  });

  test('describe un acceso sin dueño con o sin nombre e ingreso', () => {
    expect(
      unknownAccessView({ uid: 'a', name: 'Rosa Inventada', joinedAt: hoursFromNow(-2) }, NOW),
    ).toMatchObject({ title: 'Rosa Inventada', detail: 'Ingresó hace 2 h' });
    expect(unknownAccessView({ uid: 'b', name: null, joinedAt: null }, NOW)).toMatchObject({
      title: 'Sin nombre publicado',
      detail: 'Todavía no ingresó',
    });
  });
});
