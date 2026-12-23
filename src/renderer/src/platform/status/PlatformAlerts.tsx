import { useState } from 'react';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EffectList } from '../shared/EffectList';
import { usePlatform } from '../shared/PlatformProvider';
import styles from './PlatformAlerts.module.css';
import { serverChangeView, unknownAccessesNotice } from './platform-alerts-view';

type PlatformAlertsProps = { showsUnknownAccesses: boolean; onReview: () => void };

export function PlatformAlerts({ showsUnknownAccesses, onReview }: PlatformAlertsProps) {
  const { status, changeServer } = usePlatform();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isChanging, setIsChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status?.isEnabled) return null;
  const { blockedServerChange, unknownAccesses } = status;
  const change = blockedServerChange && serverChangeView(blockedServerChange);
  const hasUnknown = showsUnknownAccesses && unknownAccesses.length > 0;

  async function confirmChange() {
    setIsChanging(true);
    const outcome = await changeServer();
    setIsChanging(false);
    setIsConfirming(false);
    setError(outcome.ok ? null : outcome.message);
  }

  if (!change && !hasUnknown && !error) return null;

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
      {hasUnknown && (
        <Notice
          tone="warning"
          title={unknownAccessesNotice(unknownAccesses.length)}
          detail="Revisá si los reconocés y retirá los que sobran."
          action={<Button onClick={onReview}>Revisar</Button>}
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
