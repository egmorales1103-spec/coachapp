import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { usePlatform } from '../shared/PlatformProvider';
import styles from './SyncIndicator.module.css';
import { syncView } from './sync-view';

const CLOCK_REFRESH_MS = 30_000;

export function SyncIndicator() {
  const { status, failure, isSyncing, sync } = usePlatform();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (status) setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), CLOCK_REFRESH_MS);
    return () => clearInterval(timer);
  }, [status]);

  if (!status?.isEnabled) return null;
  const view = syncView(status, failure, now);

  return (
    <div className={styles.indicator} data-tone={view.tone}>
      <Icon name={view.icon} size={18} className={styles.icon} />
      <div className={styles.text}>
        <span role="status" className={styles.title}>
          {isSyncing ? 'Sincronizando…' : view.title}
        </span>
        {view.detail && <span className={styles.detail}>{view.detail}</span>}
      </div>
      <IconButton
        icon="refresh-cw"
        label={view.tone === 'calm' ? 'Sincronizar ahora' : 'Reintentar sincronización'}
        isBusy={isSyncing}
        onClick={() => void sync()}
      />
    </div>
  );
}
