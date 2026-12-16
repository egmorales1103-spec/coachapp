import { type ReactNode, useId } from 'react';
import { APP_NAME } from '../../../shared/app-config';
import type { IconName } from '../assets/icons/lucide-icons';
import { Icon } from '../components/Icon';
import styles from './SecurityLayout.module.css';
import { LOSS_WARNING } from './security-view';

type SecurityLayoutProps = {
  icon: IconName;
  title: string;
  description: string;
  children?: ReactNode;
};

export function SecurityLayout({ icon, title, description, children }: SecurityLayoutProps) {
  const titleId = useId();

  return (
    <main className={styles.page}>
      <p className={styles.brand}>{APP_NAME}</p>
      <section className={styles.card} aria-labelledby={titleId}>
        <Icon name={icon} size={28} className={styles.icon} />
        <header className={styles.header}>
          <h1 id={titleId}>{title}</h1>
          <p className={styles.description}>{description}</p>
        </header>
        {children}
        <p className={styles.warning}>{LOSS_WARNING}</p>
      </section>
    </main>
  );
}
