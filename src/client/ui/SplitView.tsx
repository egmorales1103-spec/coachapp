import type { ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './SplitView.module.css';

interface SplitViewProps {
  list: ReactNode;
  detail: ReactNode;
}

export function SplitView({ list, detail }: SplitViewProps) {
  return (
    <div className={styles.split}>
      <div className={styles.list}>{list}</div>
      <div className={styles.detail}>{detail}</div>
    </div>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className={styles.back}>
      <Icon name="chevron-left" size={22} />
      {label}
    </a>
  );
}
