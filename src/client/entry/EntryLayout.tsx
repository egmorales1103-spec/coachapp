import type { ReactNode } from 'react';
import { APP_NAME } from '../../shared/app-config';
import styles from './EntryLayout.module.css';

interface EntryLayoutProps {
  title: string;
  lead: string;
  children: ReactNode;
}

export function EntryLayout({ title, lead, children }: EntryLayoutProps) {
  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <p className={styles.brand}>
          <img src="/icons/icon-192.png" alt="" width={44} height={44} />
          {APP_NAME}
        </p>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.lead}>{lead}</p>
        {children}
      </div>
    </main>
  );
}
