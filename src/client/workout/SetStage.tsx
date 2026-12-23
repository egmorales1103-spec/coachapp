import type { Ref } from 'react';
import { EVENT_LIMITS } from '../../shared/platform/client-events';
import { formatKilos, formatLoad, parseKilos } from '../format';
import { Button } from '../ui/Button';
import styles from './SetStage.module.css';
import { Stepper } from './Stepper';
import {
  currentEntry,
  LOAD_STEP_GRAMS,
  referenceSet,
  type SetDraft,
  setsOf,
  type WorkoutSession,
} from './workout-session';

const nextLoad = (grams: number | null, direction: 1 | -1): number | null => {
  if (grams === null) return direction === 1 ? LOAD_STEP_GRAMS : null;
  const moved = grams + direction * LOAD_STEP_GRAMS;
  return moved <= 0 ? null : moved;
};

interface SetStageProps {
  session: WorkoutSession;
  logRef: Ref<HTMLButtonElement>;
  onChange: (draft: Partial<SetDraft>) => void;
  onLog: () => void;
}

export function SetStage({ session, logRef, onChange, onLog }: SetStageProps) {
  const entry = currentEntry(session);
  const setNumber = setsOf(session, entry.id).length + 1;
  const reference = referenceSet(session, entry, setNumber);
  const { reps, loadGrams } = session.draft;

  const typeReps = (text: string) => {
    if (/^\d{1,4}$/.test(text)) onChange({ reps: Math.min(Number(text), EVENT_LIMITS.reps) });
  };
  const typeLoad = (text: string) => {
    if (text.trim() === '') onChange({ loadGrams: null });
    const grams = parseKilos(text);
    if (grams !== null) onChange({ loadGrams: grams === 0 ? null : grams });
  };

  return (
    <section className={styles.set} aria-label={`Serie ${setNumber}`}>
      <Stepper
        label="Repeticiones"
        text={String(reps)}
        hint={reference ? `La vez pasada: ${reference.reps}` : null}
        inputMode="numeric"
        decreaseLabel="Una repetición menos"
        increaseLabel="Una repetición más"
        canDecrease={reps > 0}
        onStep={(direction) => onChange({ reps: reps + direction })}
        onType={typeReps}
      />
      <Stepper
        label="Kilos"
        text={loadGrams === null ? '' : formatKilos(loadGrams)}
        hint={reference ? `La vez pasada: ${formatLoad(reference.loadGrams)}` : 'Opcional'}
        inputMode="decimal"
        decreaseLabel="Dos kilos y medio menos"
        increaseLabel="Dos kilos y medio más"
        canDecrease={loadGrams !== null}
        onStep={(direction) => onChange({ loadGrams: nextLoad(loadGrams, direction) })}
        onType={typeLoad}
      />
      <Button ref={logRef} variant="primary" isBlock isLarge icon="check" onClick={onLog}>
        Registrar serie {setNumber}
      </Button>
    </section>
  );
}
