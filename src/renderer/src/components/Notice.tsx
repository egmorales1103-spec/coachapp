import type { ReactNode } from 'react';
import type { IconName } from '../assets/icons/lucide-icons';
import { Icon } from './Icon';
import styles from './Notice.module.css';

export type NoticeTone = 'error' | 'warning' | 'success';

const NOTICE_ICONS: Record<NoticeTone, IconName> = {
  error: 'circle-alert',
  warning: 'triangle-alert',
  success: 'circle-check',
};

type NoticeProps = {
  tone: NoticeTone;
  title: string;
  detail?: string | null;
  action?: ReactNode;
  icon?: IconName | null;
  children?: ReactNode;
};

export function Notice({
  tone,
  title,
  detail,
  action,
  icon = NOTICE_ICONS[tone],
  children,
}: NoticeProps) {
  return (
    <div
      className={`${styles.notice} ${styles[tone]}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {icon && <Icon name={icon} size={18} className={styles.icon} />}
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {detail && <p className={styles.detail}>{detail}</p>}
        {children}
      </div>
      {action}
    </div>
  );
}
