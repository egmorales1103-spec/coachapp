import { type ReactNode, useId, useState } from 'react';
import type { Program, WorkoutResult } from '../../../../shared/platform/coach-ipc';
import { Icon } from '../../components/Icon';
import { durationLabel } from '../shared/time-view';
import {
  type SetView,
  type WorkoutExerciseView,
  workoutDetail,
  workoutSetsLabel,
  workoutShare,
} from './client-space-view';
import styles from './WorkoutItem.module.css';

type WorkoutItemProps = {
  workout: WorkoutResult;
  title: string;
  subtitle: string;
  routines: readonly Program[] | null;
  isOpenAtStart?: boolean;
  action?: ReactNode;
};

export function WorkoutItem({
  workout,
  title,
  subtitle,
  routines,
  isOpenAtStart = false,
  action,
}: WorkoutItemProps) {
  const [isOpen, setIsOpen] = useState(isOpenAtStart);
  const detailId = useId();

  return (
    <div className={styles.workout}>
      <button
        type="button"
        className={styles.summary}
        aria-expanded={isOpen}
        aria-controls={detailId}
        onClick={() => setIsOpen(!isOpen)}
      >
        <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} className={styles.chevron} />
        <span className={styles.titles}>
          <span className={styles.title}>{title}</span>
          <span className={styles.subtitle}>{subtitle}</span>
        </span>
        <span className={styles.duration}>
          {durationLabel(workout.startedAt, workout.finishedAt)}
        </span>
        <span className={styles.progress}>
          <span>{workoutSetsLabel(workout)}</span>
          <span className={styles.track} aria-hidden="true">
            <span
              className={styles.fill}
              style={{ inlineSize: `${workoutShare(workout) * 100}%` }}
            />
          </span>
        </span>
      </button>
      <div id={detailId} hidden={!isOpen} className={styles.detail}>
        {isOpen && (
          <>
            <ul className={styles.exercises}>
              {workoutDetail(workout, routines ?? []).map((exercise) => (
                <li key={exercise.entryId} className={styles.exercise}>
                  <ExerciseHeading exercise={exercise} isCompared={routines !== null} />
                  <ol className={styles.sets}>
                    {exercise.sets.map((set) => (
                      <li key={set.setNumber} className={styles.set} data-outcome={set.outcome}>
                        <SetContent set={set} />
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ul>
            {action && <div className={styles.action}>{action}</div>}
          </>
        )}
      </div>
    </div>
  );
}

type ExerciseHeadingProps = { exercise: WorkoutExerciseView; isCompared: boolean };

function ExerciseHeading({ exercise, isCompared }: ExerciseHeadingProps) {
  const planned = exercise.planned ?? 'Ya no está en su rutina';
  return (
    <div className={styles.heading}>
      <span className={styles.exerciseName}>{exercise.name}</span>
      {isCompared && (
        <span className={styles.planned}>
          {exercise.planned ? `Planeado: ${planned}` : planned}
        </span>
      )}
    </div>
  );
}

function SetContent({ set }: { set: SetView }) {
  return (
    <>
      <span className={styles.spoken}>{set.description}</span>
      <span aria-hidden="true" className={styles.setText}>
        {set.outcome === 'below' && <Icon name="arrow-down" size={14} />}
        {set.outcome === 'missing' ? (
          set.reps
        ) : (
          <>
            <strong>{set.reps}</strong> rep.
            {set.load && <span className={styles.load}>{set.load}</span>}
            {set.outcome === 'extra' && <span className={styles.load}>extra</span>}
          </>
        )}
      </span>
    </>
  );
}
