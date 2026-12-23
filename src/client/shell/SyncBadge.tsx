import { countOf } from '../format';
import { Icon } from '../ui/Icon';
import { useClientState } from './client-context';
import styles from './SyncBadge.module.css';

export function SyncBadge() {
  const { isOffline, isUnsaved, queue } = useClientState();
  const pending = queue.filter(({ status }) => status === 'pending').length;
  const label = [
    isUnsaved ? 'Sin guardar aquí' : null,
    isOffline ? 'Sin conexión' : null,
    pending > 0 ? countOf(pending, 'por enviar', 'por enviar') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <p className={styles.badge} role="status">
      {label && (
        <span className={styles.label}>
          <Icon
            name={isUnsaved ? 'triangle-alert' : isOffline ? 'cloud-off' : 'cloud-upload'}
            size={16}
          />
          {label}
        </span>
      )}
    </p>
  );
}
