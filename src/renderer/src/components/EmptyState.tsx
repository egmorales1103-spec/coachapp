import type { IconName } from '../assets/icons/lucide-icons';
import styles from './EmptyState.module.css';
import { Icon } from './Icon';

type EmptyStateProps = {
  title: string;
  description: string;
  icon?: IconName;
};

export function EmptyState({ title, description, icon }: EmptyStateProps) {
  return (
    <div className={styles.emptyState}>
      {icon && (
        <div className={styles.iconBox}>
          <Icon name={icon} size={26} />
        </div>
      )}
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.description}>{description}</p>
    </div>
  );
}
