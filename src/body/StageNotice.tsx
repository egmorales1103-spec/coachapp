import type { StageStatus } from './use-stage';
import styles from './viewer.module.css';

export function StageNotice({ status, label }: { status: StageStatus; label: string }) {
  if (status.name === 'loading') {
    const percent = Math.round(status.share * 100);
    return (
      <div className={styles.notice}>
        <span>{label}</span>
        <progress className={styles.progress} max={100} value={percent} aria-label={label} />
      </div>
    );
  }
  if (status.name === 'recovering') {
    return (
      <p className={styles.notice} role="status">
        Recuperando la vista 3D…
      </p>
    );
  }
  return null;
}
