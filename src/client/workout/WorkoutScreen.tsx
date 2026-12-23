import { useEffect, useRef, useState } from 'react';
import { findExercise } from '../../shared/platform/exercises';
import { ExerciseSheet } from '../exercises/ExerciseSheet';
import { formatCountdown, formatLoad, formatReps } from '../format';
import { useServices } from '../shell/client-context';
import { goTo } from '../shell/route';
import { SyncBadge } from '../shell/SyncBadge';
import { Button, IconButton } from '../ui/Button';
import { EndSheet } from './EndSheet';
import { PlanSheet } from './PlanSheet';
import { RestStage } from './RestStage';
import { unlockRestSound } from './rest-signal';
import { SetStage } from './SetStage';
import { SummaryStage } from './SummaryStage';
import { useWakeLock } from './use-wake-lock';
import styles from './WorkoutScreen.module.css';
import {
  currentEntry,
  plannedSets,
  setsOf,
  stageOf,
  type WorkoutAction,
  type WorkoutSession,
} from './workout-session';

const NOTICEABLE_DELAY_MS = 5_000;

type OpenSheet = 'exercise' | 'plan' | 'end' | null;

const restEndMessage = (overdueMs: number | null): string | null => {
  if (overdueMs === null) return null;
  return overdueMs > NOTICEABLE_DELAY_MS
    ? `El descanso terminó hace ${formatCountdown(overdueMs)}.`
    : 'Terminó el descanso. Te toca.';
};

function SetStrip({ session }: { session: WorkoutSession }) {
  const entry = currentEntry(session);
  const done = setsOf(session, entry.id);
  return (
    <ol className={styles.strip} aria-label="Series de este ejercicio">
      {Array.from({ length: entry.sets }, (_, index) => index + 1).map((number) => {
        const set = done[number - 1];
        const isCurrent = number === done.length + 1;
        return (
          <li
            key={number}
            className={styles.chip}
            data-done={set ? true : undefined}
            aria-current={isCurrent ? 'step' : undefined}
          >
            <span className="visually-hidden">{`Serie ${number}: `}</span>
            {set ? (
              <>
                {set.reps}
                {set.loadGrams !== null && ` × ${formatLoad(set.loadGrams)}`}
              </>
            ) : (
              <>
                <span aria-hidden="true">{number}</span>
                <span className="visually-hidden">{isCurrent ? 'ahora' : 'pendiente'}</span>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ExerciseHeader({
  session,
  isResting,
  onOpen,
}: {
  session: WorkoutSession;
  isResting: boolean;
  onOpen: () => void;
}) {
  const entry = currentEntry(session);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const entryId = entry.id;

  useEffect(() => {
    if (entryId) titleRef.current?.focus({ preventScroll: true });
  }, [entryId]);

  return (
    <header className={styles.exercise}>
      <p className={styles.kicker}>
        {isResting ? 'Sigue' : 'Ahora'} · Serie {setsOf(session, entry.id).length + 1} de{' '}
        {entry.sets}
      </p>
      <h1 ref={titleRef} tabIndex={-1} className={styles.name}>
        {findExercise(entry.exerciseId)?.name}
      </h1>
      <p className={styles.goal}>
        {formatReps(entry.repsMin, entry.repsMax)} repeticiones
        {entry.loadHint && ` · ${entry.loadHint}`}
      </p>
      {!isResting && entry.note && <p className={styles.note}>{entry.note}</p>}
      <SetStrip session={session} />
      {!isResting && (
        <div className={styles.help}>
          <Button variant="quiet" icon="info" aria-haspopup="dialog" onClick={onOpen}>
            Cómo se hace
          </Button>
        </div>
      )}
    </header>
  );
}

export function WorkoutScreen({ session }: { session: WorkoutSession }) {
  const { store } = useServices();
  const [openSheet, setOpenSheet] = useState<OpenSheet>(null);
  const [restMessage, setRestMessage] = useState<string | null>(null);
  const stage = stageOf(session);
  const total = plannedSets(session.entries);
  const done = session.sets.length;
  useWakeLock();

  const apply = (action: WorkoutAction) => void store.applyToWorkout(action);
  const closeSheet = () => setOpenSheet(null);
  const logSet = () => {
    unlockRestSound();
    setRestMessage(null);
    apply({ type: 'log-set', now: Date.now() });
  };
  const finishRest = (overdueMs: number | null) => {
    setRestMessage(restEndMessage(overdueMs));
    apply({ type: 'finish-rest' });
  };

  if (stage === 'summary') return <SummaryStage session={session} />;

  return (
    <div className={styles.screen}>
      <div className={styles.bar}>
        <IconButton icon="x" label="Cerrar y seguir después" onClick={() => goTo('hoy')} />
        <div className={styles.advance}>
          <p>
            {done} de {total} series
          </p>
          <progress value={done} max={total} aria-label="Avance del entrenamiento" />
        </div>
        <IconButton
          icon="list-ordered"
          label="Ver lo que sigue"
          aria-haspopup="dialog"
          onClick={() => setOpenSheet('plan')}
        />
      </div>
      <main className={styles.main} data-stage={stage}>
        <div className={styles.badge}>
          <SyncBadge />
        </div>
        <p role="status" className={styles.restMessage}>
          {stage === 'set' ? restMessage : null}
        </p>
        <ExerciseHeader
          session={session}
          isResting={stage === 'rest'}
          onOpen={() => setOpenSheet('exercise')}
        />
        <div className={styles.controls}>
          {stage === 'rest' && session.rest ? (
            <RestStage
              rest={session.rest}
              onExtend={(seconds) => apply({ type: 'extend-rest', seconds, now: Date.now() })}
              onFinish={finishRest}
            />
          ) : (
            <SetStage
              key={`${session.currentEntryId}/${done}`}
              session={session}
              onChange={(draft) => apply({ type: 'change-draft', draft })}
              onLog={logSet}
            />
          )}
          <div className={styles.secondary}>
            <Button
              variant="quiet"
              icon="undo-2"
              disabled={session.steps.length === 0}
              onClick={() => {
                setRestMessage(null);
                apply({ type: 'undo' });
              }}
            >
              Deshacer
            </Button>
            <Button
              variant="quiet"
              icon="skip-forward"
              onClick={() => {
                setRestMessage(null);
                apply({ type: 'skip-exercise' });
              }}
            >
              Saltar ejercicio
            </Button>
          </div>
        </div>
      </main>
      {openSheet === 'exercise' && (
        <ExerciseSheet
          exerciseId={currentEntry(session).exerciseId}
          note={currentEntry(session).note}
          onClose={closeSheet}
        />
      )}
      {openSheet === 'plan' && (
        <PlanSheet
          session={session}
          onClose={closeSheet}
          onGoTo={(entryId) => {
            closeSheet();
            setRestMessage(null);
            apply({ type: 'go-to', entryId });
          }}
          onEnd={() => setOpenSheet('end')}
        />
      )}
      {openSheet === 'end' && <EndSheet session={session} onClose={closeSheet} />}
    </div>
  );
}
