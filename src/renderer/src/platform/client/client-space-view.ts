import { formatInvitationCode, parseInvitationCode } from '../../../../shared/platform/access';
import type {
  AccessStatus,
  ClientSpaceStatus,
  Invitation,
  MealCompliance,
  PlanRequest,
  PlatformStatus,
  Program,
  WorkoutResult,
} from '../../../../shared/platform/coach-ipc';
import {
  publishableProblem,
  type RoutineDay,
  type RoutineExercise,
  weekdayOf,
} from '../../../../shared/platform/programs';
import { addDays, dateParts, type IsoDate } from '../../../../shared/rules/date';
import { exerciseName } from '../routines/routine-view';
import { countLabel } from '../shared/form-view';
import { dayLabel, deadlineLabel, elapsedLabel } from '../shared/time-view';
import { WEEKDAYS } from '../shared/weekdays-view';

export const CLIENT_SPACE_TITLE = 'Espacio del cliente';
export const CLIENT_SPACE_LOAD_ERROR = 'No se pudo cargar el espacio del cliente.';
export const CLIENT_SPACE_UNEXPECTED_MESSAGE =
  'Todo sigue guardado en tu computadora. Probá de nuevo.';
export const CLIENT_ACTION_UNEXPECTED_MESSAGE = 'No se pudo completar la acción. Intentá de nuevo.';
export const COACH_NAME_EMPTY_CODE = 'coach-name-empty';
export const MEAL_STRIP_DAYS = 14;

export const REVOKE_EFFECTS: readonly string[] = [
  'Primero se baja a esta computadora lo último que registró tu cliente.',
  'Después se cierran sus sesiones y se borra de internet todo lo suyo: lo publicado y sus registros.',
  'Si no hay internet, el retiro queda pendiente y todavía puede entrar hasta que se envíe.',
  'Acá conservás sus rutinas, su dieta, sus cobros y su historial.',
  'Si lo volvés a invitar, su celular empieza de cero.',
];

export const WITHDRAW_EFFECTS: readonly string[] = [
  'Se borra de internet la rutina, la dieta y los datos que publicaste para esta persona.',
  'Si no hay internet, el retiro queda pendiente hasta que se envíe.',
  'Acá conservás sus rutinas, su dieta, sus cobros y su historial.',
];

export type UploadCause = 'offline' | 'paused' | 'rejected' | 'sending';

export type UploadStatus = Pick<PlatformStatus, 'outcome' | 'blockedServerChange'>;

export function uploadCause(status: UploadStatus | null): UploadCause {
  if (status === null) return 'sending';
  if (status.blockedServerChange !== null) return 'paused';
  return status.outcome === 'offline' || status.outcome === 'rejected' ? status.outcome : 'sending';
}

const PAUSED_DETAIL = 'La sincronización está en pausa: revisá el aviso de arriba.';
const RETRY_DETAIL = 'Se vuelve a intentar solo; si sigue pasando, avisá al soporte.';

const UPLOAD_DETAILS: Record<UploadCause, string> = {
  offline: 'Se sube solo cuando haya internet.',
  paused: PAUSED_DETAIL,
  rejected: `Hubo un problema y no se pudo subir. ${RETRY_DETAIL}`,
  sending: 'Se está subiendo.',
};

const REMOVAL_DETAILS: Record<UploadCause, string> = {
  offline: 'Se retira cuando haya internet.',
  paused: PAUSED_DETAIL,
  rejected: `Hubo un problema y no se pudo retirar. ${RETRY_DETAIL}`,
  sending: 'Se está retirando.',
};

export const pendingRemovalDetail = (cause: UploadCause): string =>
  `${REMOVAL_DETAILS[cause]} Mientras tanto todavía puede entrar.`;

export type AccessView = {
  tag: string;
  tone: 'neutral' | 'info' | 'success';
  icon: 'clock-3' | 'circle-slash' | 'circle-check';
  detail: string;
  inviteLabel: string;
  canRevoke: boolean;
};

type InvitationState = Pick<ClientSpaceStatus, 'invitationExpiresAt' | 'isInvitationUploaded'>;

const isPast = (instant: string | null, now: Date): boolean =>
  instant !== null && Date.parse(instant) <= now.getTime();

function invitedView(
  { invitationExpiresAt, isInvitationUploaded }: InvitationState,
  now: Date,
): AccessView {
  const base = { icon: 'clock-3', inviteLabel: 'Generar otro código', canRevoke: true } as const;
  if (isPast(invitationExpiresAt, now)) {
    return {
      ...base,
      tag: 'Invitación vencida',
      tone: 'neutral',
      detail: 'No entró a tiempo. Generá otro código.',
    };
  }
  if (!isInvitationUploaded) {
    return {
      ...base,
      tag: 'Invitación sin subir',
      tone: 'neutral',
      detail: 'El código todavía no sirve: falta subir la invitación.',
    };
  }
  const deadline = invitationExpiresAt === null ? null : deadlineLabel(invitationExpiresAt, now);
  return {
    ...base,
    tag: 'Invitado',
    tone: 'info',
    detail: deadline ? `El código vence ${deadline}.` : 'Todavía no entró.',
  };
}

const UNCONFIRMED_ACCESS_DETAIL =
  'En la conexión actual no tiene acceso. En la anterior falta confirmar el retiro.';

const WITHDRAWN_DETAIL = 'Se borró de internet lo que le habías publicado.';

const CODE_WAITING_DETAILS: Record<UploadCause, string> = {
  offline: 'se sube solo cuando haya internet.',
  paused: 'la sincronización está en pausa.',
  rejected: 'hubo un problema al subirlo y se vuelve a intentar solo.',
  sending: 'se está subiendo.',
};

const FIXED_ACCESS_VIEWS: Record<Exclude<AccessStatus, 'invited'>, AccessView> = {
  'not-invited': {
    tag: 'Sin invitar',
    tone: 'neutral',
    icon: 'circle-slash',
    detail: 'Todavía no puede entrar desde su celular.',
    inviteLabel: 'Invitar',
    canRevoke: false,
  },
  active: {
    tag: 'Activo',
    tone: 'success',
    icon: 'circle-check',
    detail: 'Ya entró a su espacio desde el celular.',
    inviteLabel: 'Invitar otro dispositivo',
    canRevoke: true,
  },
  revoked: {
    tag: 'Acceso revocado',
    tone: 'neutral',
    icon: 'circle-slash',
    detail: 'Ya no puede entrar. Acá conservás su historial.',
    inviteLabel: 'Volver a invitar',
    canRevoke: false,
  },
};

type AccessState = InvitationState &
  Pick<
    ClientSpaceStatus,
    | 'access'
    | 'hasPendingRevocation'
    | 'unconfirmedRemovalAt'
    | 'unconfirmedRemovalDismissedAt'
    | 'wasInvited'
  >;

const isNewCodeWaiting = (space: AccessState, now: Date): boolean =>
  space.invitationExpiresAt !== null &&
  !space.isInvitationUploaded &&
  !isPast(space.invitationExpiresAt, now);

export function accessView(space: AccessState, cause: UploadCause, now: Date): AccessView {
  if (space.access === 'invited') return invitedView(space, now);
  const view = FIXED_ACCESS_VIEWS[space.access];
  if (space.access === 'active' && isNewCodeWaiting(space, now)) {
    return {
      ...view,
      detail: `${view.detail} El código nuevo todavía no sirve: ${CODE_WAITING_DETAILS[cause]}`,
    };
  }
  if (space.access !== 'revoked') return view;
  if (!space.hasPendingRevocation && space.unconfirmedRemovalAt !== null) {
    const dismissedAt = space.unconfirmedRemovalDismissedAt;
    return {
      ...view,
      tag: 'Retiro sin confirmar',
      tone: dismissedAt === null ? 'info' : 'neutral',
      detail:
        dismissedAt === null
          ? UNCONFIRMED_ACCESS_DETAIL
          : `No pudimos confirmar que perdió el acceso en la conexión anterior. Dejaste de recibir avisos ${elapsedLabel(dismissedAt, now)}.`,
    };
  }
  if (!space.hasPendingRevocation) {
    return space.wasInvited ? view : { ...view, tag: 'Retirado', detail: WITHDRAWN_DETAIL };
  }
  return {
    ...view,
    tag: 'Retiro pendiente',
    tone: 'info',
    icon: 'clock-3',
    detail: space.wasInvited
      ? pendingRemovalDetail(cause)
      : `${REMOVAL_DETAILS[cause]} Mientras tanto sigue guardado en internet.`,
  };
}

export const hasOpenAccess = ({
  access,
  publishedAt,
  hasPendingRevocation,
  unconfirmedRemovalAt,
  asksDeletion,
}: Pick<
  ClientSpaceStatus,
  'access' | 'publishedAt' | 'hasPendingRevocation' | 'unconfirmedRemovalAt' | 'asksDeletion'
>): boolean =>
  access === 'invited' ||
  access === 'active' ||
  publishedAt !== null ||
  hasPendingRevocation ||
  unconfirmedRemovalAt !== null ||
  asksDeletion;

export const hasUnseenPublication = ({
  access,
  publishedAt,
}: Pick<ClientSpaceStatus, 'access' | 'publishedAt'>): boolean =>
  access === 'not-invited' && publishedAt !== null;

export type FormerClientNotice = { title: string; detail: string };

export function formerClientNotice(
  name: string,
  space: Pick<ClientSpaceStatus, 'access' | 'invitationExpiresAt' | 'publishedAt'>,
  now: Date,
): FormerClientNotice | null {
  const { access, invitationExpiresAt } = space;
  if (hasUnseenPublication(space)) {
    return {
      title: `${name} ya no es cliente, pero lo que le publicaste sigue en internet`,
      detail: 'Nunca lo invitaste, así que no lo puede ver. Si ya no hace falta, retiralo.',
    };
  }
  const decision = 'Si ya no corresponde, revocalo; no se retira solo.';
  if (access === 'active') {
    return {
      title: `${name} ya no es cliente, pero todavía puede entrar`,
      detail: `Sigue viendo lo último que recibió. ${decision}`,
    };
  }
  if (access !== 'invited') return null;
  return {
    title: `${name} ya no es cliente, pero su acceso sigue abierto`,
    detail: `${isPast(invitationExpiresAt, now) ? 'Su invitación venció sin que entrara.' : 'Tiene una invitación sin usar.'} ${decision}`,
  };
}

export function billingDetail(
  space: Pick<ClientSpaceStatus, 'sharesBilling' | 'publishedAt' | 'isUploaded' | 'access'>,
  cause: UploadCause,
): string {
  const isPending = space.publishedAt !== null && !space.isUploaded;
  if (!space.sharesBilling) {
    return isPending
      ? `Pendiente. ${UPLOAD_DETAILS[cause]} Si ya veía su plan y sus cobros, mientras tanto los sigue viendo.`
      : 'No ve su plan ni sus cobros.';
  }
  if (space.publishedAt === null) return 'Su plan, sus fechas y sus cobros van cuando publiqués.';
  if (isPending) return `Pendiente. ${UPLOAD_DETAILS[cause]}`;
  return space.access === 'active'
    ? 'Puede ver su plan, sus fechas y sus cobros. Se actualizan solos.'
    : 'Su plan, sus fechas y sus cobros están listos para cuando entre.';
}

export function readableCode(code: string): string {
  const parsed = parseInvitationCode(code);
  return parsed.ok ? formatInvitationCode(parsed.value) : code;
}

export type InvitationUpload = 'uploaded' | UploadCause;

export function invitationUpload(
  invitation: Pick<Invitation, 'isUploaded' | 'expiresAt'>,
  space: InvitationState,
  cause: UploadCause,
): InvitationUpload {
  const isSameInvitation = space.invitationExpiresAt === invitation.expiresAt;
  const isUploaded = invitation.isUploaded || (isSameInvitation && space.isInvitationUploaded);
  return isUploaded ? 'uploaded' : cause;
}

export const invitationPendingDetail = (cause: UploadCause): string =>
  `${UPLOAD_DETAILS[cause]} Podés copiarlo ya, pero no abre hasta que suba la invitación.`;

export type PublishState = 'nothing' | 'changes' | 'waiting' | 'published';

export type PublishView = {
  state: PublishState;
  icon: 'cloud-upload' | 'pencil' | 'cloud-off' | 'cloud-check';
  title: string;
  detail: string;
  actionLabel: string;
};

type PublishedSpace = InvitationState &
  Pick<
    ClientSpaceStatus,
    'access' | 'publishedAt' | 'hasUnpublishedChanges' | 'isUploaded' | 'unconfirmedRemovalAt'
  >;

const revokedPublicationDetail = ({ unconfirmedRemovalAt }: PublishedSpace): string =>
  unconfirmedRemovalAt === null
    ? 'Al revocar el acceso se retira lo publicado.'
    : 'En la conexión anterior puede seguir lo último que publicaste.';

function readyDetail(space: PublishedSpace, now: Date): string {
  if (space.access === 'active') return 'Tu cliente ya puede ver la última versión.';
  if (space.access !== 'invited') return 'Quedó listo. Falta invitar a tu cliente para que lo vea.';
  if (isPast(space.invitationExpiresAt, now)) {
    return 'Quedó listo, pero la invitación venció. Generá otro código.';
  }
  return space.isInvitationUploaded
    ? 'Quedó listo. Lo ve cuando entre con su invitación.'
    : 'Quedó listo. Falta que suba la invitación para que pueda entrar.';
}

function changesDetail(space: PublishedSpace, elapsed: string): string {
  if (!space.isUploaded) return `Lo que publicaste ${elapsed} todavía no subió.`;
  return space.access === 'active'
    ? `Tu cliente sigue viendo lo que publicaste ${elapsed}.`
    : `Publicaste por última vez ${elapsed}.`;
}

export function publishView(space: PublishedSpace, cause: UploadCause, now: Date): PublishView {
  if (space.publishedAt === null) {
    return {
      state: 'nothing',
      icon: 'cloud-upload',
      title: space.access === 'revoked' ? 'No hay nada publicado' : 'Todavía no publicaste nada',
      detail:
        space.access === 'revoked'
          ? revokedPublicationDetail(space)
          : 'Tu cliente ve su rutina y su dieta cuando las publicás.',
      actionLabel: 'Publicar',
    };
  }
  const elapsed = elapsedLabel(space.publishedAt, now);
  if (space.hasUnpublishedChanges) {
    return {
      state: 'changes',
      icon: 'pencil',
      title: 'Cambios sin publicar',
      detail: changesDetail(space, elapsed),
      actionLabel: 'Publicar cambios',
    };
  }
  if (!space.isUploaded) {
    return {
      state: 'waiting',
      icon: 'cloud-off',
      title: 'Pendiente de subir',
      detail: `Publicaste ${elapsed}. ${UPLOAD_DETAILS[cause]}`,
      actionLabel: 'Publicar',
    };
  }
  return {
    state: 'published',
    icon: 'cloud-check',
    title: `Publicado ${elapsed}`,
    detail: readyDetail(space, now),
    actionLabel: 'Publicar',
  };
}

export function publishBlocker(
  space: Pick<ClientSpaceStatus, 'access' | 'routines' | 'diet' | 'publishedAt'>,
): string | null {
  if (space.access === 'revoked') return 'Volvé a invitarlo para publicar.';
  const programs = space.diet ? [...space.routines, space.diet] : space.routines;
  if (programs.length === 0 && space.publishedAt === null) {
    return 'Asignale una rutina o una dieta para publicar.';
  }
  for (const program of programs) {
    const problem = publishableProblem(program);
    if (problem) return `«${program.name}»: ${problem}`;
  }
  return null;
}

export type MealDay = {
  date: IsoDate;
  letter: string;
  dayOfMonth: number;
  done: number;
  planned: number;
  share: number;
  isToday: boolean;
  description: string;
};

const mealsLabel = (done: number, planned: number): string =>
  `${done} de ${countLabel(planned, 'comida marcada', 'comidas marcadas')}`;

export function mealStrip(meals: readonly MealCompliance[], today: IsoDate): MealDay[] {
  return Array.from({ length: MEAL_STRIP_DAYS }, (_, index) => {
    const date = addDays(today, index - MEAL_STRIP_DAYS + 1);
    const { done, planned } = meals.find((meal) => meal.date === date) ?? { done: 0, planned: 0 };
    const label = dayLabel(date, today);
    return {
      date,
      letter: WEEKDAYS.find(({ id }) => id === weekdayOf(date))?.letter ?? '',
      dayOfMonth: dateParts(date).day,
      done,
      planned,
      share: planned === 0 ? 0 : Math.min(done / planned, 1),
      isToday: date === today,
      description: `${label}: ${planned === 0 ? 'sin comidas planeadas' : mealsLabel(done, planned)}`,
    };
  });
}

export function mealTotalLabel(days: readonly MealDay[]): string {
  const planned = days.reduce((total, day) => total + day.planned, 0);
  const done = days.reduce((total, day) => total + day.done, 0);
  return planned === 0 ? 'Sin comidas planeadas en estos días' : mealsLabel(done, planned);
}

export type SetOutcome = 'done' | 'below' | 'missing' | 'extra';

export type SetView = {
  setNumber: number;
  outcome: SetOutcome;
  reps: string;
  load: string | null;
  description: string;
};

export type WorkoutExerciseView = {
  entryId: string;
  name: string;
  planned: string | null;
  sets: SetView[];
};

const OUTCOME_TEXTS: Record<SetOutcome, string> = {
  done: 'como estaba planeado',
  below: 'menos repeticiones que las planeadas',
  missing: 'sin hacer',
  extra: 'serie extra',
};

const loadFormat = new Intl.NumberFormat('es-CR', { maximumFractionDigits: 3 });

export const loadLabel = (grams: number): string => `${loadFormat.format(grams / 1000)} kg`;

export const repsRange = ({
  repsMin,
  repsMax,
}: Pick<RoutineExercise, 'repsMin' | 'repsMax'>): string =>
  repsMin === repsMax ? String(repsMin) : `${repsMin} a ${repsMax}`;

export const plannedLabel = (entry: RoutineExercise): string =>
  [`${countLabel(entry.sets, 'serie', 'series')} de ${repsRange(entry)}`, entry.loadHint]
    .filter(Boolean)
    .join(' · ');

function setOutcome(setNumber: number, reps: number, entry: RoutineExercise | null): SetOutcome {
  if (!entry) return 'done';
  if (setNumber > entry.sets) return 'extra';
  return reps < entry.repsMin ? 'below' : 'done';
}

function loggedSetView(set: WorkoutResult['sets'][number], entry: RoutineExercise | null): SetView {
  const outcome = setOutcome(set.setNumber, set.reps, entry);
  const load = set.loadGrams === null ? null : loadLabel(set.loadGrams);
  const effort = `${countLabel(set.reps, 'repetición', 'repeticiones')}${load ? ` con ${load}` : ''}`;
  const comparison = entry ? `, ${OUTCOME_TEXTS[outcome]}` : '';
  return {
    setNumber: set.setNumber,
    outcome,
    reps: String(set.reps),
    load,
    description: `Serie ${set.setNumber}: ${effort}${comparison}`,
  };
}

const missingSetView = (setNumber: number): SetView => ({
  setNumber,
  outcome: 'missing',
  reps: 'Sin hacer',
  load: null,
  description: `Serie ${setNumber}: ${OUTCOME_TEXTS.missing}`,
});

function setViews(logged: WorkoutResult['sets'], entry: RoutineExercise | null): SetView[] {
  const doneNumbers = new Set(logged.map(({ setNumber }) => setNumber));
  const missing = Array.from({ length: entry?.sets ?? 0 }, (_, index) => index + 1)
    .filter((setNumber) => !doneNumbers.has(setNumber))
    .map(missingSetView);
  return [...logged.map((set) => loggedSetView(set, entry)), ...missing].sort(
    (first, second) => first.setNumber - second.setNumber,
  );
}

function plannedDay(
  workout: Pick<WorkoutResult, 'sets'>,
  routines: readonly Program[],
): RoutineDay | null {
  const entryIds = new Set(workout.sets.map(({ entryId }) => entryId));
  const days = routines.flatMap((routine) => (routine.kind === 'routine' ? routine.body.days : []));
  return days.find(({ exercises }) => exercises.some(({ id }) => entryIds.has(id))) ?? null;
}

export function workoutDetail(
  workout: Pick<WorkoutResult, 'sets'>,
  routines: readonly Program[],
): WorkoutExerciseView[] {
  const entries = plannedDay(workout, routines)?.exercises ?? [];
  const setsOf = (id: string) => workout.sets.filter(({ entryId }) => entryId === id);
  const plannedIds = new Set(entries.map(({ id }) => id));
  const unplannedIds = new Set(
    workout.sets.map(({ entryId }) => entryId).filter((id) => !plannedIds.has(id)),
  );
  return [
    ...entries.map((entry) => ({
      entryId: entry.id,
      name: exerciseName(entry.exerciseId),
      planned: plannedLabel(entry),
      sets: setViews(setsOf(entry.id), entry),
    })),
    ...[...unplannedIds].map((entryId) => {
      const logged = setsOf(entryId);
      return {
        entryId,
        name: exerciseName(logged[0]?.exerciseId ?? ''),
        planned: null,
        sets: setViews(logged, null),
      };
    }),
  ];
}

type WorkoutProgress = Pick<WorkoutResult, 'sets' | 'plannedSets'>;

export const workoutSetsLabel = ({ sets, plannedSets }: WorkoutProgress): string =>
  plannedSets === 0
    ? countLabel(sets.length, 'serie', 'series')
    : `${sets.length} de ${countLabel(plannedSets, 'serie', 'series')}`;

export const workoutShare = ({ sets, plannedSets }: WorkoutProgress): number =>
  plannedSets === 0 ? 1 : Math.min(sets.length / plannedSets, 1);

export const newestFirst = (workouts: readonly WorkoutResult[]): WorkoutResult[] =>
  [...workouts].sort((first, second) => second.startedAt.localeCompare(first.startedAt));

export const planRequestKey = ({
  contactId,
  uid,
}: Pick<PlanRequest, 'contactId' | 'uid'>): string => `${contactId}/${uid}`;

export const pendingFirst = (requests: readonly PlanRequest[]): PlanRequest[] =>
  [...requests].sort((first, second) => {
    const isFirstPending = first.resolvedAt === null;
    if (isFirstPending !== (second.resolvedAt === null)) return isFirstPending ? -1 : 1;
    return second.requestedAt.localeCompare(first.requestedAt);
  });
