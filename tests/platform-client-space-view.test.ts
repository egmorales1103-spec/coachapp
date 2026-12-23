import { describe, expect, test } from 'vitest';
import { workoutsByDate } from '../src/renderer/src/platform/activity/activity-view';
import {
  accessView,
  billingDetail,
  formerClientNotice,
  hasOpenAccess,
  hasUnseenPublication,
  invitationUpload,
  mealStrip,
  mealTotalLabel,
  pendingFirst,
  publishBlocker,
  publishView,
  uploadCause,
  workoutDetail,
  workoutSetsLabel,
  workoutShare,
} from '../src/renderer/src/platform/client/client-space-view';
import {
  deletionProgressDetail,
  deletionRequestView,
  isCoachNameMissing,
  serverChangeView,
  unconfirmedRemovalView,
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

const OPEN = {
  access: 'active',
  hasPendingRevocation: false,
  unconfirmedRemovalAt: null,
  unconfirmedRemovalDismissedAt: null,
  invitationExpiresAt: null,
  isInvitationUploaded: false,
  wasInvited: true,
} as const;

describe('acceso del cliente', () => {
  const invited = (hours: number, isInvitationUploaded = true) =>
    accessView(
      {
        ...OPEN,
        access: 'invited',
        invitationExpiresAt: hoursFromNow(hours),
        isInvitationUploaded,
      },
      'offline',
      NOW,
    );

  test('distingue una invitación vigente, sin subir y vencida', () => {
    expect(invited(5)).toMatchObject({
      tag: 'Invitado',
      detail: 'El código vence hoy a las 15:00.',
    });
    expect(invited(5, false)).toMatchObject({
      tag: 'Invitación sin subir',
      detail: 'El código todavía no sirve: falta subir la invitación.',
    });
    expect(invited(-1).tag).toBe('Invitación vencida');
  });

  test('un retiro solo se da por hecho cuando se confirmó', () => {
    const revoked = { ...OPEN, access: 'revoked' } as const;
    expect(accessView(revoked, 'offline', NOW).tag).toBe('Acceso revocado');
    expect(accessView({ ...revoked, hasPendingRevocation: true }, 'offline', NOW)).toMatchObject({
      tag: 'Retiro pendiente',
      detail: 'Se retira cuando haya internet. Mientras tanto todavía puede entrar.',
    });
    expect(
      accessView({ ...revoked, hasPendingRevocation: true }, 'rejected', NOW).detail,
    ).not.toContain('internet');
  });

  test('solo se revoca lo que existe', () => {
    const canRevoke = (access: 'not-invited' | 'active' | 'revoked') =>
      accessView({ ...OPEN, access }, 'sending', NOW).canRevoke;
    expect([canRevoke('not-invited'), canRevoke('active'), canRevoke('revoked')]).toEqual([
      false,
      true,
      false,
    ]);
  });

  test('una invitación sirve solo si es esa misma la que subió', () => {
    const invitation = { isUploaded: false, expiresAt: hoursFromNow(72) };
    const uploaded = { invitationExpiresAt: invitation.expiresAt, isInvitationUploaded: true };
    const earlier = { ...uploaded, invitationExpiresAt: hoursFromNow(20) };
    expect(invitationUpload({ ...invitation, isUploaded: true }, earlier, 'sending')).toBe(
      'uploaded',
    );
    expect(invitationUpload(invitation, uploaded, 'offline')).toBe('uploaded');
    expect(invitationUpload(invitation, earlier, 'sending')).toBe('sending');
    expect(
      invitationUpload(invitation, { ...uploaded, isInvitationUploaded: false }, 'offline'),
    ).toBe('offline');
  });

  test('la causa de lo pendiente sale del último intento', () => {
    const blockedServerChange = { previousUrl: '', pendingRemovals: 1, currentAccesses: 0 };
    expect(uploadCause(null)).toBe('sending');
    expect(uploadCause({ outcome: 'synced', blockedServerChange: null })).toBe('sending');
    expect(uploadCause({ outcome: 'offline', blockedServerChange: null })).toBe('offline');
    expect(uploadCause({ outcome: 'rejected', blockedServerChange: null })).toBe('rejected');
    expect(uploadCause({ outcome: 'rejected', blockedServerChange })).toBe('paused');
  });

  test('un retiro que quedó en la conexión anterior no se da por hecho', () => {
    const removal = {
      ...OPEN,
      access: 'revoked' as const,
      wasInvited: true,
      unconfirmedRemovalAt: hoursFromNow(-30),
    };
    expect(accessView(removal, 'sending', NOW)).toMatchObject({
      tag: 'Retiro sin confirmar',
      detail: expect.stringContaining('falta confirmar'),
    });
    expect(accessView({ ...removal, hasPendingRevocation: true }, 'offline', NOW).tag).toBe(
      'Retiro pendiente',
    );
    const dismissed = { ...removal, unconfirmedRemovalDismissedAt: hoursFromNow(-1) };
    expect(accessView(dismissed, 'sending', NOW)).toMatchObject({
      tag: 'Retiro sin confirmar',
      tone: 'neutral',
      detail: expect.stringContaining('No pudimos confirmar que perdió el acceso'),
    });
    expect(hasOpenAccess({ ...removal, publishedAt: null, asksDeletion: false })).toBe(true);
    const view = unconfirmedRemovalView(
      {
        contactName: 'Ana Ficticia',
        revokedAt: hoursFromNow(-1),
        serverUrl: 'http://192.168.0.20:4310',
        canBeSent: true,
      },
      NOW,
    );
    expect(view.title).toBe('El retiro de Ana Ficticia quedó sin confirmar');
    expect(view.detail).toContain('hace 1 h');
    expect(view.detail).toContain('puede seguir entrando');
    expect(view.detail).toContain('http://192.168.0.20:4310');
    expect(deletionProgressDetail(true, hoursFromNow(-1))).toContain('sin confirmar');
    expect(deletionProgressDetail(false, null)).toBeNull();
  });

  test('a un ex cliente se le ofrece revocar solo si el acceso sigue abierto', () => {
    const noticeFor = (access: 'not-invited' | 'invited' | 'active' | 'revoked') =>
      formerClientNotice(
        'Ana',
        { access, invitationExpiresAt: hoursFromNow(5), publishedAt: null },
        NOW,
      );
    expect(noticeFor('active')?.title).toBe('Ana ya no es cliente, pero todavía puede entrar');
    expect(noticeFor('invited')?.detail).toContain('invitación sin usar');
    expect(noticeFor('revoked')).toBeNull();
    expect(noticeFor('not-invited')).toBeNull();
    const closed = {
      access: 'revoked',
      publishedAt: null,
      hasPendingRevocation: false,
      unconfirmedRemovalAt: null,
      unconfirmedRemovalDismissedAt: null,
      asksDeletion: false,
    } as const;
    expect(hasOpenAccess(closed)).toBe(false);
    expect(hasOpenAccess({ ...closed, hasPendingRevocation: true })).toBe(true);
    expect(hasOpenAccess({ ...closed, asksDeletion: true })).toBe(true);
  });

  test('a un ex cliente sin invitar se le ofrece retirar lo publicado', () => {
    const published = { access: 'not-invited', publishedAt: hoursFromNow(-2) } as const;
    expect(
      formerClientNotice('Ana', { ...published, invitationExpiresAt: null }, NOW)?.title,
    ).toContain('lo que le publicaste sigue en internet');
    expect(hasUnseenPublication(published)).toBe(true);
    expect(hasUnseenPublication({ ...published, publishedAt: null })).toBe(false);
    expect(
      hasOpenAccess({
        ...published,
        hasPendingRevocation: false,
        unconfirmedRemovalAt: null,
        asksDeletion: false,
      }),
    ).toBe(true);
    const withdrawn = { ...OPEN, access: 'revoked', wasInvited: false } as const;
    expect(accessView(withdrawn, 'offline', NOW).tag).toBe('Retirado');
    const pending = accessView({ ...withdrawn, hasPendingRevocation: true }, 'offline', NOW);
    expect(pending.detail).toBe(
      'Se retira cuando haya internet. Mientras tanto sigue guardado en internet.',
    );
  });

  test('un código nuevo sin subir se avisa aunque el cliente ya haya entrado', () => {
    const waiting = { ...OPEN, invitationExpiresAt: hoursFromNow(5) };
    expect(accessView(waiting, 'offline', NOW).detail).toContain(
      'El código nuevo todavía no sirve: se sube solo cuando haya internet.',
    );
    expect(accessView({ ...waiting, isInvitationUploaded: true }, 'offline', NOW).detail).toBe(
      'Ya entró a su espacio desde el celular.',
    );
  });

  test('dejar de compartir cobros queda pendiente hasta que sube', () => {
    const space = {
      access: 'active',
      sharesBilling: false,
      publishedAt: hoursFromNow(-1),
      isUploaded: false,
    } as const;
    expect(billingDetail(space, 'offline')).toBe(
      'Pendiente. Se sube solo cuando haya internet. Si ya veía su plan y sus cobros, mientras tanto los sigue viendo.',
    );
    expect(billingDetail({ ...space, isUploaded: true }, 'sending')).toBe(
      'No ve su plan ni sus cobros.',
    );
    const shared = { ...space, sharesBilling: true };
    expect(billingDetail(shared, 'rejected')).toContain('no se pudo subir');
    expect(billingDetail({ ...shared, publishedAt: null }, 'sending')).toContain('publiqués');
    expect(billingDetail({ ...shared, isUploaded: true }, 'sending')).toContain('Puede ver');
    expect(
      billingDetail({ ...shared, isUploaded: true, access: 'not-invited' }, 'sending'),
    ).toContain('cuando entre');
  });
});

describe('publicar', () => {
  const base = {
    ...OPEN,
    publishedAt: hoursFromNow(-1),
    hasUnpublishedChanges: false,
    isUploaded: true,
  };

  test('dice en qué estado está lo publicado', () => {
    const stateOf = (changes: object) => publishView({ ...base, ...changes }, 'sending', NOW).state;
    expect(stateOf({ publishedAt: null })).toBe('nothing');
    expect(
      publishView({ ...base, publishedAt: null, access: 'revoked' }, 'sending', NOW).title,
    ).toBe('No hay nada publicado');
    expect(stateOf({ hasUnpublishedChanges: true })).toBe('changes');
    expect(stateOf({ isUploaded: false })).toBe('waiting');
    expect(publishView(base, 'sending', NOW)).toMatchObject({
      state: 'published',
      title: 'Publicado hace 1 h',
      detail: 'Tu cliente ya puede ver la última versión.',
    });
  });

  test('sin invitar o sin entrar no dice que el cliente lo ve', () => {
    const detailOf = (changes: object) =>
      publishView({ ...base, ...changes }, 'sending', NOW).detail;
    expect(detailOf({ access: 'not-invited' })).toBe(
      'Quedó listo. Falta invitar a tu cliente para que lo vea.',
    );
    const invited = { access: 'invited', invitationExpiresAt: hoursFromNow(5) };
    expect(detailOf({ ...invited, isInvitationUploaded: true })).toContain('cuando entre');
    expect(detailOf(invited)).toContain('Falta que suba la invitación');
    expect(detailOf({ ...invited, invitationExpiresAt: hoursFromNow(-5) })).toContain('venció');
    expect(detailOf({ hasUnpublishedChanges: true, isUploaded: false })).toBe(
      'Lo que publicaste hace 1 h todavía no subió.',
    );
  });

  test('solo culpa a internet cuando falta internet', () => {
    const waiting = { ...base, isUploaded: false };
    expect(publishView(waiting, 'offline', NOW).detail).toContain('cuando haya internet');
    for (const cause of ['rejected', 'paused', 'sending'] as const) {
      expect(publishView(waiting, cause, NOW).detail).not.toContain('internet');
    }
  });

  test('explica por qué todavía no se puede publicar', () => {
    const empty = {
      access: 'active' as const,
      routines: [],
      diet: null,
      publishedAt: null,
    };
    expect(publishBlocker(empty)).toContain('Asignale');
    expect(publishBlocker({ ...empty, publishedAt: hoursFromNow(-1) })).toBeNull();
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
    unconfirmedRemovals: [],
    deletionRequests: [],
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
    expect(view.detail).not.toContain('http');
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

  test('el pedido de borrado muestra su plazo en días hábiles', () => {
    const friday = new Date(2026, 11, 11, 15, 0).toISOString();
    expect(deletionRequestView('Ana', friday, NOW)).toEqual({
      title: 'Ana pidió que borrés sus datos',
      detail: 'Lo pidió el 11 dic. El plazo de 5 días hábiles vence el viernes 18 dic.',
    });
    const overdue = deletionRequestView('Ana', new Date(2026, 11, 4, 9).toISOString(), NOW);
    expect(overdue.detail).toBe('El plazo de 5 días hábiles venció el viernes 11 dic.');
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
