import type { LoggedSet } from '../../shared/platform/client-events';
import { findExercise } from '../../shared/platform/exercises';
import { formatLoad } from '../format';
import styles from './SetsByExercise.module.css';

function groupByEntry(sets: readonly LoggedSet[]): [string, LoggedSet[]][] {
  const groups = new Map<string, LoggedSet[]>();
  for (const set of sets) groups.set(set.entryId, [...(groups.get(set.entryId) ?? []), set]);
  return [...groups];
}

const describeSet = ({ reps, loadGrams }: LoggedSet): string =>
  loadGrams === null ? String(reps) : `${reps} × ${formatLoad(loadGrams)}`;

export function SetsByExercise({ sets }: { sets: readonly LoggedSet[] }) {
  return (
    <ul className={styles.exercises}>
      {groupByEntry(sets).map(([entryId, group]) => (
        <li key={entryId}>
          <h3>{findExercise(group[0]?.exerciseId ?? '')?.name}</h3>
          <ol className={styles.sets}>
            {group.map((set) => (
              <li key={set.setNumber}>{describeSet(set)}</li>
            ))}
          </ol>
        </li>
      ))}
    </ul>
  );
}
