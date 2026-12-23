import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanRequest, PlatformActivity } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Notice } from '../../components/Notice';
import { CLIENT_ACTION_UNEXPECTED_MESSAGE, planRequestKey } from '../client/client-space-view';
import { PlanRequests } from '../client/PlanRequests';
import { WorkoutItem } from '../client/WorkoutItem';
import { CoachNameDialog } from '../shared/CoachNameDialog';
import { usePlatform } from '../shared/PlatformProvider';
import { platformApi } from '../shared/platform-api';
import { type Load, loadFrom, request } from '../shared/request';
import { localDate } from '../shared/time-view';
import { DismissRemoval } from '../status/DismissRemoval';
import { pendingDeletionView, unconfirmedRemovalView } from '../status/platform-alerts-view';
import styles from './ActivityScreen.module.css';
import {
  ACTIVITY_LOAD_ERROR,
  ACTIVITY_TITLE,
  ACTIVITY_UNEXPECTED_MESSAGE,
  workoutsByDate,
} from './activity-view';
import { UnknownAccesses } from './UnknownAccesses';

type ActivityScreenProps = { onOpenContact: (contactId: number) => void };

export function ActivityScreen({ onOpenContact }: ActivityScreenProps) {
  const { status } = usePlatform();
  const [load, setLoad] = useState<Load<PlatformActivity>>({ status: 'loading' });
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const latestLoad = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++latestLoad.current;
    const outcome = await request(
      () => platformApi.getPlatformActivity(),
      ACTIVITY_UNEXPECTED_MESSAGE,
    );
    if (ticket === latestLoad.current) setLoad(loadFrom(outcome));
  }, []);

  useEffect(() => {
    if (status !== null) void reload();
  }, [reload, status]);

  async function resolve(planRequest: PlanRequest) {
    if (busyKey !== null) return;
    setBusyKey(planRequestKey(planRequest));
    setError(null);
    const { uid, contactId } = planRequest;
    const outcome = await request(
      () => platformApi.resolvePlanRequest({ uid, contactId }),
      CLIENT_ACTION_UNEXPECTED_MESSAGE,
    );
    setBusyKey(null);
    if (!outcome.ok) setError(outcome.message);
    await reload();
  }

  const activity = load.status === 'loaded' ? load.value : null;
  const pending = activity?.planRequests.filter(({ resolvedAt }) => resolvedAt === null) ?? [];
  const groups = workoutsByDate(activity?.workouts ?? [], localDate(new Date()));
  const unknownAccesses = status?.unknownAccesses ?? [];
  const deletionRequests = status?.deletionRequests ?? [];
  const unconfirmedRemovals = status?.unconfirmedRemovals ?? [];
  const isEmpty =
    unconfirmedRemovals.length === 0 &&
    deletionRequests.length === 0 &&
    unknownAccesses.length === 0 &&
    activity !== null &&
    pending.length === 0 &&
    groups.length === 0;
  const coachName = status?.coachName.trim() ?? '';

  return (
    <section className={styles.screen} aria-labelledby="activity-title">
      <header className={styles.header}>
        <div>
          <h1 id="activity-title">{ACTIVITY_TITLE}</h1>
          <p className={styles.subtitle}>
            {coachName
              ? `Tus clientes te ven como ${coachName}`
              : 'Tus clientes todavía no ven tu nombre'}
          </p>
        </div>
        <Button onClick={() => setIsRenaming(true)}>
          {coachName ? 'Cambiar tu nombre' : 'Escribir tu nombre'}
        </Button>
      </header>

      {error && <Notice tone="error" title={error} />}
      {load.status === 'loading' && <p className={styles.subtitle}>Cargando…</p>}
      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={ACTIVITY_LOAD_ERROR}
          detail={load.message}
          action={
            <Button icon="refresh-cw" onClick={() => void reload()}>
              Reintentar
            </Button>
          }
        />
      )}
      {isEmpty && (
        <EmptyState
          icon="activity"
          title="Todavía no hay actividad"
          description="Acá aparecen los entrenamientos que terminan tus clientes y los planes que te piden."
        />
      )}
      {deletionRequests.map((asked) => (
        <Notice
          key={asked.contactId}
          tone="warning"
          {...pendingDeletionView(asked, new Date())}
          action={
            <Button
              onClick={() => onOpenContact(asked.contactId)}
              aria-label={`Ver ficha de ${asked.contactName}`}
            >
              Ver ficha
            </Button>
          }
        />
      ))}
      {unconfirmedRemovals.map((removal) => (
        <Notice
          key={`${removal.uid}/${removal.serverUrl}`}
          tone="warning"
          {...unconfirmedRemovalView(removal, new Date())}
          action={
            removal.contactId === null ? (
              <DismissRemoval removal={removal} onFailure={setError} />
            ) : (
              <Button
                onClick={() => removal.contactId !== null && onOpenContact(removal.contactId)}
                aria-label={`Ver ficha de ${removal.contactName}`}
              >
                Ver ficha
              </Button>
            )
          }
        />
      ))}
      <UnknownAccesses accesses={unknownAccesses} />
      {pending.length > 0 && (
        <section className={styles.card} aria-labelledby="activity-requests">
          <h2 id="activity-requests">Pedidos de plan</h2>
          <PlanRequests
            requests={pending}
            showsClient
            busyKey={busyKey}
            onResolve={(planRequest) => void resolve(planRequest)}
            secondaryAction={({ contactId, contactName }) => (
              <Button
                onClick={() => onOpenContact(contactId)}
                aria-label={`Ver ficha de ${contactName}`}
              >
                Ver ficha
              </Button>
            )}
          />
        </section>
      )}
      {groups.length > 0 && (
        <section className={styles.card} aria-labelledby="activity-workouts">
          <h2 id="activity-workouts">Entrenamientos</h2>
          {groups.map(({ date, label, workouts }) => (
            <div key={date} className={styles.group}>
              <h3>{label}</h3>
              <ul>
                {workouts.map((workout) => (
                  <li key={`${workout.contactId}/${workout.uid}`}>
                    <WorkoutItem
                      workout={workout}
                      title={workout.contactName}
                      subtitle={`${workout.dayName} · ${workout.routineName}`}
                      routines={null}
                      action={
                        <Button onClick={() => onOpenContact(workout.contactId)}>
                          Comparar con lo planeado
                        </Button>
                      }
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      {isRenaming && (
        <CoachNameDialog
          title="Tu nombre"
          description="Es el nombre que ven tus clientes en su espacio."
          submitLabel="Guardar"
          onClose={() => setIsRenaming(false)}
          onSaved={() => setIsRenaming(false)}
        />
      )}
    </section>
  );
}
