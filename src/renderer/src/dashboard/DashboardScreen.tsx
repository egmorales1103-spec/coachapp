import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Amount } from '../money/Amount';
import styles from './DashboardScreen.module.css';
import {
  DASHBOARD_EMPTY_DESCRIPTION,
  DASHBOARD_EMPTY_TITLE,
  DASHBOARD_FAILED_LABEL,
  DASHBOARD_LOADING_LABEL,
  DASHBOARD_TITLE,
  type DashboardLoad,
  dashboardCards,
  dataDateLabel,
  GO_TO_CONTACTS_LABEL,
  loadDashboard,
} from './dashboard-view';

type DashboardScreenProps = { onGoToContacts: () => void };

export function DashboardScreen({ onGoToContacts }: DashboardScreenProps) {
  const [load, setLoad] = useState<DashboardLoad>({ status: 'loading' });
  const requestCountRef = useRef(0);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const reload = useCallback(async () => {
    const requestId = ++requestCountRef.current;
    setLoad({ status: 'loading' });
    const next = await loadDashboard(window.api.getDashboard);
    if (requestId === requestCountRef.current) setLoad(next);
  }, []);

  useEffect(() => {
    void reload();
    return window.api.onGenerationReport(() => void reload());
  }, [reload]);

  function retry() {
    titleRef.current?.focus();
    void reload();
  }

  return (
    <section
      className={styles.screen}
      aria-labelledby="dashboard-title"
      aria-busy={load.status === 'loading'}
    >
      <header>
        <h1 id="dashboard-title" ref={titleRef} tabIndex={-1}>
          {DASHBOARD_TITLE}
        </h1>
        {load.status === 'loading' && <p className={styles.summary}>{DASHBOARD_LOADING_LABEL}</p>}
        {load.status === 'failed' && <p className={styles.summary}>{DASHBOARD_FAILED_LABEL}</p>}
        {load.status === 'ready' && (
          <p className={styles.summary}>{dataDateLabel(load.dashboard.today)}</p>
        )}
      </header>

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={load.message}
          action={
            <Button icon="refresh-cw" onClick={retry}>
              Reintentar
            </Button>
          }
        />
      )}

      {load.status === 'empty' && (
        <EmptyState
          icon="users"
          title={DASHBOARD_EMPTY_TITLE}
          description={DASHBOARD_EMPTY_DESCRIPTION}
          action={<Button onClick={onGoToContacts}>{GO_TO_CONTACTS_LABEL}</Button>}
        />
      )}

      {load.status === 'ready' && (
        <ul className={styles.cards}>
          {dashboardCards(load.dashboard).map(({ id, title, figure, details }) => (
            <li key={id} className={styles.card}>
              <h2 className={styles.cardTitle}>{title}</h2>
              <p className={styles.figure}>
                {figure.kind === 'money' ? <Amount money={figure.money} /> : figure.count}
              </p>
              {details.map((detail) => (
                <p key={detail} className={styles.detail}>
                  {detail}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
