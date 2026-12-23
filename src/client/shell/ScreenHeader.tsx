import { type ReactNode, useEffect, useRef } from 'react';
import styles from './ScreenHeader.module.css';
import { SyncBadge } from './SyncBadge';

let hasShownAScreen = false;

interface ScreenHeaderProps {
  title: string;
  subtitle?: ReactNode;
}

export function ScreenHeader({ title, subtitle }: ScreenHeaderProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (hasShownAScreen) titleRef.current?.focus({ preventScroll: true });
    hasShownAScreen = true;
  }, []);

  return (
    <header className={styles.header}>
      <div className={styles.text}>
        <h1 ref={titleRef} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      <SyncBadge />
    </header>
  );
}
