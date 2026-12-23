import { useState } from 'react';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import { CoachNameDialog } from '../shared/CoachNameDialog';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EffectList } from '../shared/EffectList';
import { usePlatform } from '../shared/PlatformProvider';
import styles from './PlatformAlerts.module.css';
import {
  isCoachNameMissing,
  serverChangeView,
  unknownAccessesNotice,
} from './platform-alerts-view';

type PlatformAlertsProps = { showsUnknownAccesses: boolean; onReview: () => void };

export function PlatformAlerts({ showsUnknownAccesses, onReview }: PlatformAlertsProps) {
  const { status, changeServer } = usePlatform();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isChanging, setIsChanging] = useState(false);
  const [isNaming, setIsNaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status?.isEnabled) return null;
  const { blockedServerChange, unknownAccesses } = status;
  const change = blockedServerChange && serverChangeView(blockedServerChange);
  const needsName = isCoachNameMissing(status);
  const hasUnknown = showsUnknownAccesses && unknownAccesses.length > 0;

  async function confirmChange() {
    setIsChanging(true);
    const outcome = await changeServer();
    setIsChanging(false);
    setIsConfirming(false);
    setError(outcome.ok ? null : outcome.message);
  }

  if (!change && !hasUnknown && !needsName && !isNaming && !error) return null;

  return (
    <div className={styles.alerts}>
      {error && <Notice tone="error" title={error} />}
      {change && (
        <Notice
          tone="warning"
          title={change.title}
          detail={change.detail}
          action={<Button onClick={() => setIsConfirming(true)}>Usar el servidor nuevo</Button>}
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
          title="¿Usar el servidor nuevo sin retirar los accesos del anterior?"
          confirmLabel="Usar el servidor nuevo"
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
