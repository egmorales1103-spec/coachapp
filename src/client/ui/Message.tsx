import type { ReactNode } from 'react';
import { classNames } from './class-names';
import { Icon, type IconName } from './Icon';
import styles from './Message.module.css';

type Tone = 'neutral' | 'error' | 'warning' | 'success';

const TONE_ICONS: Record<Tone, IconName> = {
  neutral: 'info',
  error: 'circle-alert',
  warning: 'triangle-alert',
  success: 'circle-check',
};

interface MessageProps {
  tone?: Tone;
  title: string;
  detail?: string | null;
  icon?: IconName;
  children?: ReactNode;
}

export function Message({ tone = 'neutral', title, detail, icon, children }: MessageProps) {
  return (
    <div
      className={classNames(styles.message, styles[tone])}
      role={tone === 'error' ? 'alert' : undefined}
    >
      <Icon name={icon ?? TONE_ICONS[tone]} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {detail && <p className={styles.detail}>{detail}</p>}
        {children && <div className={styles.actions}>{children}</div>}
      </div>
    </div>
  );
}
