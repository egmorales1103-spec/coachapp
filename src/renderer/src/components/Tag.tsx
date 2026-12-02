import type { ReactNode } from 'react';
import type { IconName } from '../assets/icons/lucide-icons';
import { Icon } from './Icon';
import styles from './Tag.module.css';

export type TagTone = 'neutral' | 'emphasis' | 'info' | 'danger' | 'success';

type TagProps = {
  tone?: TagTone;
  icon?: IconName;
  children: ReactNode;
};

export function Tag({ tone = 'neutral', icon, children }: TagProps) {
  return (
    <span className={`${styles.tag} ${styles[tone]}`}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}
