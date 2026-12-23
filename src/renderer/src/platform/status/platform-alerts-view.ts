import {
  type BlockedServerChange,
  COACH_NAME_MISSING_MESSAGE,
  type DeletionRequest,
  type PlatformStatus,
  type UnconfirmedRemoval,
  type UnknownAccess,
} from '../../../../shared/platform/coach-ipc';
import { addDays } from '../../../../shared/rules/date';
import { addBusinessDays, dayLabel, elapsedLabel, localDate } from '../shared/time-view';

export const UNKNOWN_ACCESSES_TITLE = 'Accesos sin dueño';
export const UNKNOWN_ACCESSES_EXPLANATION =
  'Estas personas tienen un espacio en internet que no corresponde a ningún contacto de esta computadora. Suele pasar al restaurar una copia anterior. Mientras sigan así, sus entrenamientos no se guardan en esta computadora.';

export const UNKNOWN_ACCESS_REMOVAL_EFFECTS: readonly string[] = [
  'Se cierran sus sesiones y se borra de internet todo lo suyo: lo publicado y sus registros.',
  'Sus entrenamientos y comidas no se guardaron en esta computadora, así que no se pueden recuperar.',
  'Si sigue siendo tu cliente, invitalo de nuevo desde su ficha.',
];

export type UnknownAccessView = {
  uid: string;
  title: string;
  detail: string;
  removeLabel: string;
  confirmTitle: string;
  removedMessage: string;
};

export function unknownAccessView(
  { uid, name, joinedAt }: UnknownAccess,
  now: Date,
): UnknownAccessView {
  const owner = name ?? 'una persona sin nombre publicado';
  return {
    uid,
    title: name ?? 'Sin nombre publicado',
    detail: joinedAt === null ? 'Todavía no ingresó' : `Ingresó ${elapsedLabel(joinedAt, now)}`,
    removeLabel: `Retirar el acceso de ${owner}`,
    confirmTitle: `¿Retirar el acceso de ${owner}?`,
    removedMessage: `Pediste retirar el acceso de ${owner}. Se retira al sincronizar; hasta entonces todavía puede entrar.`,
  };
}

export const unknownAccessesNotice = (count: number): string =>
  count === 1
    ? 'Hay 1 acceso que no corresponde a ningún contacto'
    : `Hay ${count} accesos que no corresponden a ningún contacto`;

export type ServerChangeView = {
  title: string;
  detail: string;
  effects: readonly string[];
};

const remainingAccesses = ({ currentAccesses, pendingRemovals }: BlockedServerChange): string =>
  `Accesos vigentes ahí: ${currentAccesses}. Retiros sin enviar: ${pendingRemovals}.`;

const PENDING_REMOVALS_EFFECT =
  'Los retiros sin enviar no se cumplen: quedan anotados como sin confirmar y se envían si esta computadora vuelve a la conexión anterior.';

export const SERVER_CHANGE_LABEL = 'Usar la conexión nueva';

export function serverChangeView(change: BlockedServerChange): ServerChangeView {
  const remaining = remainingAccesses(change);
  return {
    title: 'La sincronización está en pausa',
    detail: `Esta computadora se conecta ahora a otro lugar, y en el anterior tus clientes todavía pueden entrar. ${remaining} Para retirarlos antes de seguir, pedile al soporte volver a la conexión anterior.`,
    effects: [
      ...(change.pendingRemovals > 0 ? [PENDING_REMOVALS_EFFECT] : []),
      `Los accesos de la conexión anterior siguen vigentes ahí: esas personas pueden ver lo último que publicaste. ${remaining}`,
      'Lo que registraron ahí y todavía no bajó a esta computadora no llega.',
      'Para entrar a la conexión nueva necesitan una invitación nueva.',
      'Acá conservás tus contactos, rutinas, dietas e historial.',
      `Si llamás al soporte, la conexión anterior es ${change.previousUrl}.`,
    ],
  };
}

const DELETION_BUSINESS_DAYS = 5;

export type DeletionRequestView = { title: string; detail: string };

export function deletionRequestView(
  name: string,
  requestedAt: string,
  now: Date,
): DeletionRequestView {
  const today = localDate(now);
  const deadline = addBusinessDays(localDate(new Date(requestedAt)), DELETION_BUSINESS_DAYS);
  const day = dayLabel(deadline, today).toLocaleLowerCase('es-CR');
  const isWeekdayName = deadline !== today && deadline !== addDays(today, -1);
  const when = isWeekdayName ? `el ${day}` : day;
  const term = `${DELETION_BUSINESS_DAYS} días hábiles`;
  return {
    title: `${name} pidió que borrés sus datos`,
    detail:
      deadline < today
        ? `El plazo de ${term} venció ${when}.`
        : `Lo pidió ${elapsedLabel(requestedAt, now)}. El plazo de ${term} vence ${when}.`,
  };
}

export const DELETION_WAITING_DETAIL =
  'Ya pediste el retiro; se cumple cuando se confirme en internet.';

export const DELETION_UNCONFIRMED_DETAIL =
  'El retiro quedó sin confirmar en la conexión anterior: sus datos pueden seguir ahí.';

export function deletionProgressDetail(
  isBeingRemoved: boolean,
  unconfirmedRemovalAt: string | null,
): string | null {
  if (unconfirmedRemovalAt !== null) return DELETION_UNCONFIRMED_DETAIL;
  return isBeingRemoved ? DELETION_WAITING_DETAIL : null;
}

export const DISMISS_REMOVAL_LABEL = 'Dejar de avisar';

export const DISMISS_REMOVAL_EFFECTS: readonly string[] = [
  'No pudimos confirmar que perdió el acceso en la conexión anterior: puede seguir entrando ahí y ver lo último que publicaste.',
  'Esto no le quita el acceso. Solo saca el aviso de Inicio y de Actividad, también si pidió borrar sus datos.',
  'Si esta computadora vuelve a esa conexión, el retiro se envía igual.',
];

export const dismissRemovalTitle = (contactName: string | null): string =>
  `¿Dejar de avisar sobre el retiro de ${contactName ?? 'una persona sin ficha'}?`;

export function unconfirmedRemovalView(
  { contactName, revokedAt, serverUrl, canBeSent }: Omit<UnconfirmedRemoval, 'uid' | 'contactId'>,
  now: Date,
): DeletionRequestView {
  const owner = contactName ?? 'una persona sin ficha';
  const solution = canBeSent
    ? `Para retirarlo, pedile al soporte volver a ${serverUrl}: se envía solo.`
    : `Esa conexión (${serverUrl}) ya no reconoce a esta computadora. Pedile al soporte que lo retire ahí.`;
  return {
    title: `El retiro de ${owner} quedó sin confirmar`,
    detail: `Lo pediste ${elapsedLabel(revokedAt, now)}. En la conexión anterior puede seguir entrando, y ahí sigue lo último que publicaste. ${solution}`,
  };
}

export const unconfirmedRemovalsNotice = (count: number): string =>
  `${count} retiros quedaron sin confirmar en una conexión anterior`;

export const UNCONFIRMED_REMOVALS_DETAIL =
  'Esas personas pueden seguir entrando ahí. Se retiran si esta computadora vuelve a esa conexión.';

export function pendingDeletionView(
  { contactName, requestedAt, isBeingRemoved, unconfirmedRemovalAt }: DeletionRequest,
  now: Date,
): DeletionRequestView {
  const view = deletionRequestView(contactName, requestedAt, now);
  const progress = deletionProgressDetail(isBeingRemoved, unconfirmedRemovalAt);
  return progress === null ? view : { ...view, detail: `${view.detail} ${progress}` };
}

export const deletionRequestsNotice = (count: number): string =>
  `${count} personas pidieron que borrés sus datos`;

export const isCoachNameMissing = ({ message }: Pick<PlatformStatus, 'message'>): boolean =>
  message === COACH_NAME_MISSING_MESSAGE;
