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
  isCoachNameMissing,
  pendingDeletionView,
  SERVER_CHANGE_LABEL,
  serverChangeView,
  UNCONFIRMED_REMOVALS_DETAIL,
  unconfirmedRemovalsNotice,
  unconfirmedRemovalView,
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
  const { blockedServerChange, unknownAccesses, deletionRequests, unconfirmedRemovals } = status;
  const [deletion, ...otherDeletions] = showsReminders ? deletionRequests : [];
  const [removal, ...otherRemovals] = showsReminders ? unconfirmedRemovals : [];
  const removalContactId = removal?.contactId ?? null;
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

  if (!change && !hasUnknown && !deletion && !removal && !needsName && !isNaming && !error)
    return null;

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
          {...pendingDeletionView(deletion, new Date())}
          action={<Button onClick={() => onOpenContact(deletion.contactId)}>Ver ficha</Button>}
        />
      )}
      {deletion && otherDeletions.length > 0 && (
        <Notice
          tone="warning"
          title={deletionRequestsNotice(deletionRequests.length)}
          detail={pendingDeletionView(deletion, new Date()).detail}
          action={<Button onClick={onReview}>Revisar</Button>}
        />
      )}
      {removal && otherRemovals.length === 0 && (
        <Notice
          tone="warning"
          {...unconfirmedRemovalView(removal, new Date())}
          action={
            removalContactId === null ? (
              <Button onClick={onReview}>Revisar</Button>
            ) : (
              <Button onClick={() => onOpenContact(removalContactId)}>Ver ficha</Button>
            )
          }
        />
      )}
      {removal && otherRemovals.length > 0 && (
        <Notice
          tone="warning"
          title={unconfirmedRemovalsNotice(unconfirmedRemovals.length)}
          detail={UNCONFIRMED_REMOVALS_DETAIL}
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
