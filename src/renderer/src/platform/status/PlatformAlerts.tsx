import { useState } from 'react';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import { CoachNameDialog } from '../shared/CoachNameDialog';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EffectList } from '../shared/EffectList';
import { usePlatform } from '../shared/PlatformProvider';
import styles from './PlatformAlerts.module.css';
import {
  deletionRequestsNotice,
  deletionRequestView,
  isCoachNameMissing,
  SERVER_CHANGE_LABEL,
  serverChangeView,
  unknownAccessesNotice,
} from './platform-alerts-view';

type PlatformAlertsProps = {
  showsReminders: boolean;
  onReview: () => void;
  onOpenContact: (contactId: number) => void;
};

export function PlatformAlerts({ showsReminders, onReview, onOpenContact }: PlatformAlertsProps) {
  const { status, changeServer } = usePlatform();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isChanging, setIsChanging] = useState(false);
  const [isNaming, setIsNaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status?.isEnabled) return null;
  const { blockedServerChange, unknownAccesses, deletionRequests } = status;
  const [deletion, ...otherDeletions] = showsReminders ? deletionRequests : [];
  const change = blockedServerChange && serverChangeView(blockedServerChange);
  const needsName = isCoachNameMissing(status);
  const hasUnknown = showsReminders && unknownAccesses.length > 0;

  async function confirmChange() {
    setIsChanging(true);
    const outcome = await changeServer();
    setIsChanging(false);
    setIsConfirming(false);
    setError(outcome.ok ? null : outcome.message);
  }

  if (!change && !hasUnknown && !deletion && !needsName && !isNaming && !error) return null;

  return (
    <div className={styles.alerts}>
      {error && <Notice tone="error" title={error} />}
      {change && (
        <Notice
          tone="warning"
          title={change.title}
          detail={change.detail}
          action={<Button onClick={() => setIsConfirming(true)}>{SERVER_CHANGE_LABEL}</Button>}
        />
      )}
      {needsName && (
        <Notice
          tone="warning"
          title="Falta tu nombre de coach"
          detail="No se pudo actualizar lo que ve una persona. Al guardar tu nombre se envía solo."
          action={<Button onClick={() => setIsNaming(true)}>Escribir tu nombre</Button>}
        />
      )}
      {deletion && otherDeletions.length === 0 && (
        <Notice
          tone="warning"
          {...deletionRequestView(deletion.contactName, deletion.requestedAt, new Date())}
          action={<Button onClick={() => onOpenContact(deletion.contactId)}>Ver ficha</Button>}
        />
      )}
      {deletion && otherDeletions.length > 0 && (
        <Notice
          tone="warning"
          title={deletionRequestsNotice(deletionRequests.length)}
          detail={
            deletionRequestView(deletion.contactName, deletion.requestedAt, new Date()).detail
          }
          action={<Button onClick={onReview}>Revisar</Button>}
        />
      )}
      {hasUnknown && (
        <Notice
          tone="warning"
          title={unknownAccessesNotice(unknownAccesses.length)}
          detail="Sus entrenamientos no se guardan en esta computadora. Revisá si los reconocés y retirá los que sobran."
          action={<Button onClick={onReview}>Revisar</Button>}
        />
      )}
      {isNaming && (
        <CoachNameDialog
          title="Tu nombre"
          description="Es el nombre que ven tus clientes en su espacio."
          submitLabel="Guardar"
          onClose={() => setIsNaming(false)}
          onSaved={() => setIsNaming(false)}
        />
      )}
      {change && isConfirming && (
        <ConfirmDialog
          title="¿Usar la conexión nueva sin retirar los accesos de la anterior?"
          confirmLabel={SERVER_CHANGE_LABEL}
          isBusy={isChanging}
          onCancel={() => setIsConfirming(false)}
          onConfirm={() => void confirmChange()}
        >
          <EffectList effects={change.effects} />
        </ConfirmDialog>
      )}
    </div>
  );
}
