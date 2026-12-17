import styles from './NewSecrets.module.css';
import { CODE_LIST_LABEL } from './security-view';

export function RecoveryCodeDisplay({ code }: { code: string }) {
  return (
    <ol className={styles.code} aria-label={CODE_LIST_LABEL}>
      {Array.from(code.matchAll(/[^-]+/g), (group) => (
        <li key={group.index}>{group[0]}</li>
      ))}
    </ol>
  );
}
