import { findExercise } from '../../shared/platform/exercises';
import { formatReps } from '../format';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import styles from './PlanSheet.module.css';
import { type EntryStatus, entryStatus, setsOf, type WorkoutSession } from './workout-session';

const STATUS_LABELS: Record<EntryStatus, string> = {
  done: 'Hecho',
  skipped: 'Saltado',
  current: 'Ahora',
  waiting: '',
};

interface PlanSheetProps {
  session: WorkoutSession;
  onClose: () => void;
  onGoTo: (entryId: string) => void;
  onEnd: () => void;
}

export function PlanSheet({ session, onClose, onGoTo, onEnd }: PlanSheetProps) {
  return (
    <Sheet
      title={session.dayName}
      onClose={onClose}
      footer={
        <Button variant="danger" isBlock onClick={onEnd}>
          Terminar antes
        </Button>
      }
    >
      <ol className={styles.plan}>
        {session.entries.map((entry, index) => {
          const status = entryStatus(session, entry);
          return (
            <li key={entry.id}>
              <button
                type="button"
                className={styles.entry}
                data-status={status}
                disabled={status === 'done'}
                aria-current={status === 'current' ? 'step' : undefined}
                onClick={() => onGoTo(entry.id)}
              >
                <span className={styles.position}>
                  {status === 'done' ? <Icon name="check" size={18} /> : index + 1}
                </span>
                <span className={styles.text}>
                  <span className={styles.name}>{findExercise(entry.exerciseId)?.name}</span>
                  <span className={styles.detail}>
                    {setsOf(session, entry.id).length} de {entry.sets} series ·{' '}
                    {formatReps(entry.repsMin, entry.repsMax)} rep.
                  </span>
                </span>
                {STATUS_LABELS[status] && (
                  <span className={styles.status}>{STATUS_LABELS[status]}</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      <p className={styles.help}>Tocá un ejercicio para pasar a él.</p>
    </Sheet>
  );
}
