import type { BlockedServerChange, UnknownAccess } from '../../../../shared/platform/coach-ipc';
import { countLabel } from '../shared/form-view';
import { elapsedLabel } from '../shared/time-view';

export const UNKNOWN_ACCESSES_TITLE = 'Accesos sin dueño';
export const UNKNOWN_ACCESSES_EXPLANATION =
  'Estas personas tienen un espacio en el servidor que no corresponde a ningún contacto de esta computadora. Suele pasar al restaurar una copia anterior.';

export const UNKNOWN_ACCESS_REMOVAL_EFFECTS: readonly string[] = [
  'Se cierran sus sesiones y se borra del servidor todo lo suyo: lo publicado y sus registros.',
  'Esta computadora no tiene esos registros, así que no se pueden recuperar.',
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

export function serverChangeView({
  previousUrl,
  pendingRemovals,
}: BlockedServerChange): ServerChangeView {
  const accesses = countLabel(pendingRemovals, 'acceso', 'accesos');
  return {
    title: 'La sincronización está en pausa',
    detail: `Cambió la dirección del servidor y ${pendingRemovals === 1 ? 'queda' : 'quedan'} ${accesses} por retirar en el anterior (${previousUrl}). Si todavía existe, volvé a esa dirección y sincronizá.`,
    effects: [
      `${pendingRemovals === 1 ? 'Queda' : 'Quedan'} ${accesses} sin retirar en ${previousUrl}. Si ese servidor sigue encendido, ${pendingRemovals === 1 ? 'esa persona puede' : 'esas personas pueden'} seguir viendo lo último que publicaste.`,
      'Lo que tus clientes registraron ahí y todavía no bajó a esta computadora no llega.',
      'Tus clientes tienen que entrar de nuevo con una invitación.',
      'Acá conservás tus contactos, rutinas, dietas e historial.',
    ],
  };
}
