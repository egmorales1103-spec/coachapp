import { useState } from 'react';
import type { ClientEvent, WorkoutEvent } from '../../shared/platform/client-events';
import type { IsoDate } from '../../shared/rules/date';
import { capitalize, countOf, formatDay, formatDuration } from '../format';
import { Button } from '../ui/Button';
import { ActionRow } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { Card, List, Section } from '../ui/Surface';
import { SetsByExercise } from '../workout/SetsByExercise';
import { workoutsIn } from '../workout/workout-history';
import styles from './HistorySection.module.css';

const PAGE_SIZE = 4;
const NEXT_PAGE_SIZE = 20;

const durationOf = ({ startedAt, finishedAt }: WorkoutEvent): string =>
  formatDuration(Date.parse(finishedAt) - Date.parse(startedAt));

export function HistorySection({
  events,
  today,
}: {
  events: readonly ClientEvent[];
  today: IsoDate;
}) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [opened, setOpened] = useState<WorkoutEvent | null>(null);
  const workouts = workoutsIn(events);
  return (
    <Section
      title="Entrenamientos"
      note={workouts.length > 0 ? countOf(workouts.length, 'hecho', 'hechos') : null}
    >
      {workouts.length === 0 ? (
        <Card>
          <p className={styles.empty}>Cuando terminés uno, queda aquí con todas sus series.</p>
        </Card>
      ) : (
        <List>
          {workouts.slice(0, visible).map((workout) => (
            <ActionRow
              key={workout.id}
              opensDialog
              onSelect={() => setOpened(workout)}
              title={workout.dayName}
              detail={`${capitalize(formatDay(workout.performedOn, today))} · ${workout.sets.length} de ${workout.plannedSets} series · ${durationOf(workout)}`}
            />
          ))}
        </List>
      )}
      {workouts.length > visible && (
        <Button variant="quiet" isBlock onClick={() => setVisible(visible + NEXT_PAGE_SIZE)}>
          Ver más
        </Button>
      )}
      {opened && (
        <Sheet title={opened.dayName} onClose={() => setOpened(null)}>
          <p className={styles.facts}>
            {capitalize(formatDay(opened.performedOn, today))} · {opened.sets.length} de{' '}
            {opened.plannedSets} series · {durationOf(opened)}
          </p>
          <div className={styles.sets}>
            <SetsByExercise sets={opened.sets} />
          </div>
        </Sheet>
      )}
    </Section>
  );
}
