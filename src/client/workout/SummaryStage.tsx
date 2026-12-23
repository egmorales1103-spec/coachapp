import { useEffect, useRef, useState } from 'react';
import { formatDuration, formatKilos } from '../format';
import { useClientState, useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { SetsByExercise } from './SetsByExercise';
import styles from './SummaryStage.module.css';
import { totalVolumeGrams } from './workout-history';
import { plannedSets, toWorkoutEvent, type WorkoutSession } from './workout-session';

export function SummaryStage({ session }: { session: WorkoutSession }) {
  const { store } = useServices();
  const { isOffline } = useClientState();
  const [isSaving, setIsSaving] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const total = plannedSets(session.entries);
  const event = toWorkoutEvent(session, new Date());
  const duration = Date.parse(event.finishedAt) - Date.parse(event.startedAt);
  const volume = totalVolumeGrams(session.sets);
  const hasSets = session.sets.length > 0;
  const isWhole = session.sets.length >= total;

  useEffect(() => titleRef.current?.focus({ preventScroll: true }), []);

  const save = async () => {
    setIsSaving(true);
    try {
      const result = await store.finishWorkout();
      if (result !== 'saved') return;
      store.announce(
        isOffline
          ? 'Entrenamiento guardado. Se envía cuando vuelva la conexión.'
          : 'Entrenamiento guardado.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className={styles.summary}>
      <div className={styles.head}>
        <p className={styles.day}>{session.dayName}</p>
        <h1 ref={titleRef} tabIndex={-1} className={styles.title}>
          {!hasSets ? 'No registraste series' : isWhole ? 'Lo hiciste completo' : 'Hasta aquí hoy'}
        </h1>
      </div>
      {hasSets && (
        <dl className={styles.facts}>
          <div>
            <dt>Series</dt>
            <dd>
              {session.sets.length}
              <span> de {total}</span>
            </dd>
          </div>
          <div>
            <dt>Duración</dt>
            <dd>{formatDuration(duration)}</dd>
          </div>
          {volume > 0 && (
            <div>
              <dt>Peso movido</dt>
              <dd>
                {formatKilos(Math.round(volume / 1000) * 1000)}
                <span> kg</span>
              </dd>
            </div>
          )}
        </dl>
      )}
      <SetsByExercise sets={session.sets} />
      <div className={styles.actions}>
        {hasSets ? (
          <Button
            variant="primary"
            isBlock
            isLarge
            busyLabel={isSaving ? 'Guardando…' : null}
            onClick={() => void save()}
          >
            Guardar entrenamiento
          </Button>
        ) : (
          <Button isBlock isLarge onClick={() => void store.discardWorkout()}>
            Salir sin guardar
          </Button>
        )}
        <Button
          variant="quiet"
          isBlock
          icon="undo-2"
          onClick={() => void store.applyToWorkout({ type: 'undo' })}
        >
          {session.isEndedEarly ? 'Seguir entrenando' : 'Deshacer lo último'}
        </Button>
      </div>
    </main>
  );
}
