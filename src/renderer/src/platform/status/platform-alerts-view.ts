import {
  type BlockedServerChange,
  COACH_NAME_MISSING_MESSAGE,
  type PlatformStatus,
  type UnknownAccess,
} from '../../../../shared/platform/coach-ipc';
import { elapsedLabel } from '../shared/time-view';

export const UNKNOWN_ACCESSES_TITLE = 'Accesos sin dueño';
export const UNKNOWN_ACCESSES_EXPLANATION =
  'Estas personas tienen un espacio en el servidor que no corresponde a ningún contacto de esta computadora. Suele pasar al restaurar una copia anterior. Mientras sigan así, sus entrenamientos no se guardan en esta computadora.';

export const UNKNOWN_ACCESS_REMOVAL_EFFECTS: readonly string[] = [
  'Se cierran sus sesiones y se borra del servidor todo lo suyo: lo publicado y sus registros.',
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
    removedMessage: `Retiraste el acceso de ${owner}. Se borra del servidor al sincronizar.`,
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

export function serverChangeView(change: BlockedServerChange): ServerChangeView {
  const { previousUrl } = change;
  const remaining = remainingAccesses(change);
  return {
    title: 'La sincronización está en pausa',
    detail: `Cambió la dirección del servidor y el anterior (${previousUrl}) todavía da acceso. ${remaining} Para retirarlos, volvé a esa dirección y sincronizá.`,
    effects: [
      `Los accesos de ${previousUrl} siguen vigentes ahí: mientras ese servidor esté encendido, esas personas pueden ver lo último que publicaste. ${remaining}`,
      'Lo que registraron ahí y todavía no bajó a esta computadora no llega.',
      'Para entrar al servidor nuevo necesitan una invitación nueva.',
      'Acá conservás tus contactos, rutinas, dietas e historial.',
    ],
  };
}

export const isCoachNameMissing = ({ message }: Pick<PlatformStatus, 'message'>): boolean =>
  message === COACH_NAME_MISSING_MESSAGE;
