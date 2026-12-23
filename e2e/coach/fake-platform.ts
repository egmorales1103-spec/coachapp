import { localDate } from '../../src/renderer/src/platform/shared/time-view';
import { encodeInvitationCode, invitationLink } from '../../src/shared/platform/access';
import type { LoggedSet } from '../../src/shared/platform/client-events';
import type {
  ClientSpaceStatus,
  PlanRequest,
  PlatformApi,
  PlatformStatus,
  Program,
  WorkoutResult,
} from '../../src/shared/platform/coach-ipc';
import { type ProgramDraft, parseProgramDraft } from '../../src/shared/platform/programs';
import { fail, ok, type Result } from '../../src/shared/result';
import { addDays } from '../../src/shared/rules/date';
import { daysAgo, fictitiousPrograms } from './fictitious-programs';

export type Scenario =
  | 'normal'
  | 'sin-internet'
  | 'error'
  | 'apagado'
  | 'vacio'
  | 'sin-nombre'
  | 'pide-borrado'
  | 'sin-dueno'
  | 'ex-cliente'
  | 'cambio-servidor';

const SERVER_URL = 'http://127.0.0.1:4310';
const HOUR_MS = 3_600_000;

type FakePlatformOptions = {
  scenario: Scenario;
  contactNames: ReadonlyMap<number, string>;
};

type SpaceState = Omit<
  ClientSpaceStatus,
  'contactId' | 'routines' | 'diet' | 'workouts' | 'planRequests'
>;

const emptySpace = (): SpaceState => ({
  access: 'not-invited',
  hasPendingRevocation: false,
  unconfirmedRemovalAt: null,
  unconfirmedRemovalDismissedAt: null,
  wasInvited: false,
  invitationExpiresAt: null,
  isInvitationUploaded: false,
  sharesBilling: false,
  publishedAt: null,
  isUploaded: false,
  hasUnpublishedChanges: false,
  asksDeletion: false,
  deletionRequestedAt: null,
  meals: [],
});

const MEALS_DONE = [4, 5, 3, 3, 4, 5, 5, 2, 0, 4, 5, 4, 5, 2];

function workoutFrom(
  program: Program,
  dayIndex: number,
  {
    days,
    contactId,
    contactName,
    skipped,
    shortfall,
  }: {
    days: number;
    contactId: number;
    contactName: string;
    skipped: number;
    shortfall: number;
  },
): WorkoutResult {
  if (program.kind !== 'routine') throw new Error('El entrenamiento necesita una rutina');
  const day = program.body.days[dayIndex];
  if (!day) throw new Error('La rutina no tiene ese día');
  const planned = day.exercises.flatMap((exercise) =>
    Array.from({ length: exercise.sets }, (_, index) => ({ exercise, setNumber: index + 1 })),
  );
  const sets: LoggedSet[] = planned
    .slice(0, planned.length - skipped)
    .map(({ exercise, setNumber }, index) => ({
      entryId: exercise.id,
      exerciseId: exercise.exerciseId,
      setNumber,
      reps: Math.max(1, exercise.repsMax - (index % 4 === 3 ? shortfall : setNumber > 2 ? 1 : 0)),
      loadGrams: exercise.loadHint.includes('kg') ? 32_500 + (index % 3) * 2_500 : null,
      doneAt: daysAgo(days, 18, 5 + index * 2),
    }));
  return {
    uid: crypto.randomUUID(),
    contactId,
    contactName,
    routineName: program.name,
    dayName: day.name,
    performedOn: localDate(new Date(daysAgo(days))),
    startedAt: daysAgo(days, 18, 2),
    finishedAt: daysAgo(days, 18, 54),
    plannedSets: planned.length,
    sets,
  };
}

function fictitiousWorkouts(programs: readonly Program[], nameOf: (id: number) => string) {
  const assigned = programs.find(({ id }) => id === 6);
  const template = programs.find(({ id }) => id === 2);
  if (!assigned || !template) return [];
  const main = { contactId: 1, contactName: nameOf(1) };
  const other = { contactId: 2, contactName: nameOf(2) };
  return [
    workoutFrom(assigned, 1, { ...main, days: 1, skipped: 2, shortfall: 4 }),
    workoutFrom(assigned, 0, { ...main, days: 2, skipped: 0, shortfall: 0 }),
    workoutFrom(template, 0, { ...other, days: 1, skipped: 0, shortfall: 1 }),
    workoutFrom(assigned, 2, { ...main, days: 5, skipped: 0, shortfall: 3 }),
    workoutFrom(assigned, 1, { ...main, days: 8, skipped: 4, shortfall: 0 }),
    workoutFrom(assigned, 0, { ...main, days: 9, skipped: 0, shortfall: 0 }),
  ];
}

function fictitiousRequests(nameOf: (id: number) => string): PlanRequest[] {
  return [
    {
      uid: crypto.randomUUID(),
      contactId: 1,
      contactName: nameOf(1),
      planName: 'Pareja',
      requestedAt: daysAgo(1, 20, 15),
      resolvedAt: null,
    },
    {
      uid: crypto.randomUUID(),
      contactId: 1,
      contactName: nameOf(1),
      planName: 'Mensual',
      requestedAt: daysAgo(40),
      resolvedAt: daysAgo(39),
    },
  ];
}

const longNamedPrograms = (): Program[] =>
  fictitiousPrograms()
    .filter(({ contactId }) => contactId === 1)
    .map((program, index) => ({
      ...program,
      id: 50 + index,
      uid: crypto.randomUUID(),
      name: 'P'.repeat(80),
      contactId: 5,
    }));

export function createFakePlatform({ scenario, contactNames }: FakePlatformOptions): PlatformApi {
  const nameOf = (id: number) => contactNames.get(id) ?? 'Cliente ficticio';
  const isEmpty = scenario === 'vacio';
  const isOffline = scenario === 'sin-internet';
  let programs = isEmpty ? [] : [...fictitiousPrograms(), ...longNamedPrograms()];
  let nextProgramId = 100;
  const workouts = isEmpty ? [] : fictitiousWorkouts(programs, nameOf);
  let requests = isEmpty ? [] : fictitiousRequests(nameOf);
  const spaces = new Map<number, SpaceState>();
  if (!isEmpty) {
    const today = localDate(new Date());
    spaces.set(1, {
      ...emptySpace(),
      access: 'active',
      wasInvited: true,
      sharesBilling: true,
      publishedAt: daysAgo(3, 16, 20),
      isUploaded: !isOffline,
      hasUnpublishedChanges: !isOffline,
      asksDeletion: scenario === 'pide-borrado',
      deletionRequestedAt: scenario === 'pide-borrado' ? daysAgo(1, 9) : null,
      meals: MEALS_DONE.map((done, index) => ({
        date: addDays(today, index - 13),
        done,
        planned: [5, 6].includes(index) ? 3 : 5,
      })).map(({ date, done, planned }) => ({ date, planned, done: Math.min(done, planned) })),
    });
  }

  let status: PlatformStatus = {
    isEnabled: scenario !== 'apagado',
    serverUrl: SERVER_URL,
    coachName: scenario === 'sin-nombre' ? '' : 'Coach Ficticio',
    pendingUploads: isOffline ? 2 : 0,
    lastSyncedAt: isEmpty ? null : new Date(Date.now() - 4 * 60_000).toISOString(),
    outcome: 'synced',
    message: null,
    unknownAccesses:
      scenario === 'sin-dueno'
        ? [
            { uid: crypto.randomUUID(), name: 'Rosa Inventada Mora', joinedAt: daysAgo(12, 8) },
            { uid: crypto.randomUUID(), name: null, joinedAt: null },
          ]
        : [],
    deletionRequests:
      scenario === 'pide-borrado'
        ? [
            {
              contactId: 1,
              contactName: nameOf(1),
              requestedAt: daysAgo(1, 9),
              isBeingRemoved: false,
              unconfirmedRemovalAt: null,
            },
          ]
        : [],
    unconfirmedRemovals: [],
    blockedServerChange: null,
  };
  if (scenario === 'cambio-servidor') {
    status = {
      ...status,
      outcome: 'rejected',
      pendingUploads: 2,
      message: 'Cambió la conexión con el espacio en línea.',
      blockedServerChange: {
        previousUrl: 'http://192.168.0.20:4310',
        pendingRemovals: 1,
        currentAccesses: 3,
      },
    };
  }
  if (isOffline) status = { ...status, outcome: 'offline' };
  if (scenario === 'error') {
    status = {
      ...status,
      outcome: 'rejected',
      message: 'El espacio en línea no reconoce esta computadora.',
    };
  }

  const listeners = new Set<(result: Result<PlatformStatus>) => void>();
  const wait = <T>(value: T, delay = 120) =>
    new Promise<T>((resolve) => setTimeout(() => resolve(value), delay));

  function changeStatus(changes: Partial<PlatformStatus>) {
    status = { ...status, ...changes };
    for (const listener of listeners) listener(ok(status));
  }

  const spaceOf = (contactId: number) => spaces.get(contactId) ?? emptySpace();
  const changeSpace = (contactId: number, changes: Partial<SpaceState>) =>
    spaces.set(contactId, { ...spaceOf(contactId), ...changes });

  const readSpace = (contactId: number): ClientSpaceStatus => {
    const assigned = programs.filter((program) => program.contactId === contactId);
    return {
      ...spaceOf(contactId),
      contactId,
      routines: assigned.filter(({ kind }) => kind === 'routine'),
      diet: assigned.find(({ kind }) => kind === 'diet') ?? null,
      workouts: workouts.filter((workout) => workout.contactId === contactId),
      planRequests: requests.filter((request) => request.contactId === contactId),
    };
  };

  function insert(draft: ProgramDraft, contactId: number | null): Program {
    if (contactId !== null && draft.kind === 'diet') {
      programs = programs.filter(
        (program) => program.contactId !== contactId || program.kind !== 'diet',
      );
    }
    const program: Program = {
      ...draft,
      id: nextProgramId++,
      uid: crypto.randomUUID(),
      contactId,
      updatedAt: new Date().toISOString(),
    };
    programs = [program, ...programs];
    if (contactId !== null) changeSpace(contactId, { hasUnpublishedChanges: true });
    return program;
  }

  const readKey = (input: unknown, key: string): unknown =>
    typeof input === 'object' && input !== null ? Reflect.get(input, key) : undefined;

  const upload = () => {
    if (isOffline) changeStatus({ pendingUploads: status.pendingUploads + 1 });
    else changeStatus({ lastSyncedAt: new Date().toISOString(), pendingUploads: 0 });
  };

  return {
    listPrograms: ({ kind }) =>
      wait(ok(programs.filter((program) => program.kind === kind && program.contactId === null))),
    createProgram: (input) => {
      const draft = parseProgramDraft(input);
      if (!draft.ok) return wait(draft);
      const contactId = readKey(input, 'contactId');
      return wait(ok(insert(draft.value, typeof contactId === 'number' ? contactId : null)), 250);
    },
    updateProgram: (input) => {
      const draft = parseProgramDraft(input);
      if (!draft.ok) return wait(draft);
      const current = programs.find(({ id }) => id === readKey(input, 'id'));
      if (!current) return wait(fail('program-not-found', 'No se encontró la rutina o la dieta.'));
      const next: Program = {
        ...draft.value,
        id: current.id,
        uid: current.uid,
        contactId: current.contactId,
        updatedAt: new Date().toISOString(),
      };
      programs = programs.map((program) => (program.id === current.id ? next : program));
      if (current.contactId !== null) {
        changeSpace(current.contactId, { hasUnpublishedChanges: true });
      }
      return wait(ok(next), 250);
    },
    archiveProgram: ({ id }) => {
      const contactId = programs.find((program) => program.id === id)?.contactId ?? null;
      programs = programs.filter((program) => program.id !== id);
      if (contactId !== null) changeSpace(contactId, { hasUnpublishedChanges: true });
      return wait(ok(null));
    },
    assignProgram: ({ id, contactId }) => {
      const source = programs.find((program) => program.id === id);
      return wait(
        source
          ? ok(insert(structuredClone(source), contactId))
          : fail('program-not-found', 'No se encontró la rutina o la dieta.'),
      );
    },
    saveProgramAsTemplate: ({ id, name }) => {
      const source = programs.find((program) => program.id === id);
      return wait(
        source
          ? ok(insert({ ...structuredClone(source), name }, null))
          : fail('program-not-found', 'No se encontró la rutina o la dieta.'),
      );
    },
    getPlatformStatus: () => wait(ok(status), 20),
    syncPlatform: async () => {
      await wait(null, 700);
      if (!isOffline && scenario !== 'error') {
        changeStatus({ lastSyncedAt: new Date().toISOString(), pendingUploads: 0 });
      }
      return ok(status);
    },
    renameCoach: ({ name }) => {
      changeStatus({ coachName: name.trim() });
      return wait(ok(status));
    },
    getPlatformActivity: () => wait(ok({ workouts, planRequests: requests })),
    getClientSpace: ({ contactId }) => wait(ok(readSpace(contactId))),
    inviteClient: ({ contactId }) => {
      const code = encodeInvitationCode(crypto.getRandomValues(new Uint8Array(16)));
      const expiresAt = new Date(Date.now() + 72 * HOUR_MS).toISOString();
      const isActive = spaceOf(contactId).access === 'active';
      changeSpace(contactId, {
        access: isActive ? 'active' : 'invited',
        invitationExpiresAt: expiresAt,
        isInvitationUploaded: !isOffline,
        wasInvited: true,
      });
      upload();
      return wait(
        ok({ code, link: invitationLink(SERVER_URL, code), expiresAt, isUploaded: false }),
        300,
      );
    },
    revokeClient: ({ contactId }) => {
      changeSpace(contactId, {
        access: 'revoked',
        publishedAt: null,
        ...(!isOffline && { asksDeletion: false, deletionRequestedAt: null }),
        hasPendingRevocation: isOffline,
        invitationExpiresAt: null,
        isInvitationUploaded: false,
      });
      changeStatus({
        deletionRequests: isOffline
          ? status.deletionRequests
          : status.deletionRequests.filter((asked) => asked.contactId !== contactId),
      });
      upload();
      return wait(ok(readSpace(contactId)), 300);
    },
    publishClient: ({ contactId }) => {
      if (status.coachName === '') {
        return wait(fail('coach-name-empty', 'Escribí tu nombre antes de publicar.'));
      }
      changeSpace(contactId, {
        publishedAt: new Date().toISOString(),
        hasUnpublishedChanges: false,
        isUploaded: !isOffline,
      });
      upload();
      return wait(ok(readSpace(contactId)), 400);
    },
    setBillingShared: ({ contactId, isShared }) => {
      changeSpace(contactId, { sharesBilling: isShared, isUploaded: !isOffline });
      return wait(ok(readSpace(contactId)));
    },
    resolvePlanRequest: ({ uid, contactId = 0 }) => {
      requests = requests.map((request) =>
        request.uid === uid && request.contactId === contactId
          ? { ...request, resolvedAt: new Date().toISOString() }
          : request,
      );
      return wait(ok(readSpace(contactId)));
    },
    removeUnknownAccess: ({ uid }) => {
      changeStatus({
        unknownAccesses: status.unknownAccesses.filter((known) => known.uid !== uid),
      });
      return wait(ok(status));
    },
    dismissRemoval: ({ uid }) => {
      changeStatus({
        unconfirmedRemovals: status.unconfirmedRemovals.filter((known) => known.uid !== uid),
      });
      return wait(ok(status));
    },
    changeServer: () => {
      changeStatus({
        blockedServerChange: null,
        outcome: 'synced',
        message: null,
        pendingUploads: 0,
      });
      return wait(ok(status), 300);
    },
    onPlatformStatus: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
