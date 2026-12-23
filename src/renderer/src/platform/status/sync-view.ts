import type { PlatformStatus } from '../../../../shared/platform/coach-ipc';
import { countLabel } from '../shared/form-view';
import { elapsedLabel } from '../shared/time-view';
import { isCoachNameMissing } from './platform-alerts-view';

export type SyncTone = 'calm' | 'waiting' | 'problem';

export type SyncView = {
  icon: 'cloud-alert' | 'cloud-off' | 'cloud-upload' | 'cloud-check';
  tone: SyncTone;
  title: string;
  detail: string | null;
};

export const SYNC_FAILED_MESSAGE =
  'Tus cambios están guardados en esta computadora. Se suben en el próximo intento.';

const pendingLabel = (count: number): string =>
  countLabel(count, 'cambio pendiente', 'cambios pendientes');

export function syncView(status: PlatformStatus, failure: string | null, now: Date): SyncView {
  const { outcome, pendingUploads, lastSyncedAt, message, blockedServerChange } = status;
  if (blockedServerChange !== null) {
    return {
      icon: 'cloud-alert',
      tone: 'problem',
      title: 'Sincronización en pausa',
      detail: 'Cambió el servidor',
    };
  }
  if (failure !== null || outcome === 'rejected') {
    return {
      icon: 'cloud-alert',
      tone: 'problem',
      title: 'No se pudo sincronizar',
      detail:
        failure ??
        (isCoachNameMissing(status)
          ? 'Falta tu nombre de coach'
          : (message ?? SYNC_FAILED_MESSAGE)),
    };
  }
  if (outcome === 'offline') {
    return {
      icon: 'cloud-off',
      tone: 'waiting',
      title: 'Sin internet',
      detail:
        pendingUploads > 0 ? `${pendingLabel(pendingUploads)} de subir` : 'Podés seguir trabajando',
    };
  }
  if (pendingUploads > 0) {
    return {
      icon: 'cloud-upload',
      tone: 'waiting',
      title: pendingLabel(pendingUploads),
      detail: 'Se suben solos',
    };
  }
  if (outcome === 'never' || lastSyncedAt === null) {
    return { icon: 'cloud-upload', tone: 'waiting', title: 'Sin sincronizar aún', detail: null };
  }
  if (message !== null) {
    return {
      icon: 'cloud-alert',
      tone: 'problem',
      title: 'Sincronizado con avisos',
      detail: message,
    };
  }
  return {
    icon: 'cloud-check',
    tone: 'calm',
    title: 'Al día',
    detail: `Revisado ${elapsedLabel(lastSyncedAt, now)}`,
  };
}
