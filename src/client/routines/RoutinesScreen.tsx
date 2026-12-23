import { useState } from 'react';
import { findExercise } from '../../shared/platform/exercises';
import { type RoutineDay, type RoutineExercise, weekdayOf } from '../../shared/platform/programs';
import type { ClientSnapshot } from '../../shared/platform/snapshot';
import { ExerciseSheet } from '../exercises/ExerciseSheet';
import { formatReps, formatRest, formatWeekdays } from '../format';
import {
  useClientState,
  useMediaQuery,
  useSnapshot,
  useToday,
  WIDE_QUERY,
} from '../shell/client-context';
import { NothingPublished } from '../shell/NothingPublished';
import { goTo } from '../shell/route';
import { ScreenHeader } from '../shell/ScreenHeader';
import { describeDay } from '../today/TrainingCard';
import { findPlannedDay, type PlannedDay, trainingToday } from '../today/today-view';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Icon } from '../ui/Icon';
import { LinkRow } from '../ui/Row';
import { BackLink, SplitView } from '../ui/SplitView';
import { List, Section } from '../ui/Surface';
import { useStartWorkout } from '../workout/use-start-workout';
import styles from './RoutinesScreen.module.css';

function DayList({ snapshot, selected }: { snapshot: ClientSnapshot; selected: string | null }) {
  const today = useToday();
  return snapshot.routines.map((routine) => (
    <Section key={routine.id} title={routine.name}>
      <List>
        {routine.body.days.map((day) => (
          <LinkRow
            key={day.id}
            href={`#/rutinas/${day.id}`}
            isSelected={day.id === selected}
            title={day.name}
            detail={
              <>
                {day.weekdays.includes(weekdayOf(today)) && (
                  <>
                    <strong className={styles.today}>Hoy</strong> ·{' '}
                  </>
                )}
                {formatWeekdays(day.weekdays)}
                <br />
                {describeDay({ routine, day })}
              </>
            }
          />
        ))}
      </List>
    </Section>
  ));
}

function ExerciseCard({ entry, onOpen }: { entry: RoutineExercise; onOpen: () => void }) {
  const exercise = findExercise(entry.exerciseId);
  return (
    <li>
      <button type="button" className={styles.exercise} aria-haspopup="dialog" onClick={onOpen}>
        <span className={styles.exerciseName}>
          {exercise?.name}
          <Icon name="chevron-right" size={18} />
        </span>
        <span className={styles.dose}>
          <strong>
            {entry.sets} × {formatReps(entry.repsMin, entry.repsMax)}
          </strong>
          <span className="visually-hidden">
            , {entry.sets} series de {formatReps(entry.repsMin, entry.repsMax)} repeticiones,
          </span>
          {entry.loadHint && <span>{entry.loadHint}</span>}
          <span>
            {entry.restSeconds === 0 ? 'Sin descanso' : `Descanso ${formatRest(entry.restSeconds)}`}
          </span>
        </span>
        {entry.note && <span className={styles.note}>{entry.note}</span>}
      </button>
    </li>
  );
}

function StartAction({ planned }: { planned: PlannedDay }) {
  const { workout } = useClientState();
  const start = useStartWorkout();
  if (planned.day.exercises.length === 0) return null;
  if (workout) {
    const isThisDay = workout.dayId === planned.day.id;
    return (
      <Button variant="primary" isBlock isLarge icon="play" onClick={() => goTo('entrenar')}>
        {isThisDay ? 'Continuar' : `Continuar ${workout.dayName}`}
      </Button>
    );
  }
  return (
    <Button variant="primary" isBlock isLarge icon="play" onClick={() => start(planned)}>
      Empezar
    </Button>
  );
}

function DayExercises({ day }: { day: RoutineDay }) {
  const [opened, setOpened] = useState<RoutineExercise | null>(null);
  if (day.exercises.length === 0) {
    return (
      <EmptyState
        icon="dumbbell"
        title="Este día está vacío"
        detail="Tu coach todavía no le puso ejercicios."
      />
    );
  }
  return (
    <>
      <ol className={styles.exercises}>
        {day.exercises.map((entry) => (
          <ExerciseCard key={entry.id} entry={entry} onOpen={() => setOpened(entry)} />
        ))}
      </ol>
      {opened && (
        <ExerciseSheet
          exerciseId={opened.exerciseId}
          note={opened.note}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

function DayDetail({ planned }: { planned: PlannedDay }) {
  return (
    <div className={styles.day}>
      <div className={styles.dayHeader}>
        <h2>{planned.day.name}</h2>
        <p>
          {formatWeekdays(planned.day.weekdays)} · {describeDay(planned)}
        </p>
      </div>
      <StartAction planned={planned} />
      <DayExercises day={planned.day} />
    </div>
  );
}

function RoutinesContent({ snapshot, dayId }: { snapshot: ClientSnapshot; dayId: string | null }) {
  const isWide = useMediaQuery(WIDE_QUERY);
  const today = useToday();
  const { events } = useClientState();
  const chosen = dayId ? findPlannedDay(snapshot, dayId) : null;

  if (isWide) {
    const [routine] = snapshot.routines;
    const [firstDay] = routine?.body.days ?? [];
    const fallback = routine && firstDay ? { routine, day: firstDay } : null;
    const shown = chosen ?? trainingToday(snapshot, events, today).waiting[0] ?? fallback;
    return (
      <>
        <ScreenHeader title="Rutinas" />
        <SplitView
          list={<DayList snapshot={snapshot} selected={shown?.day.id ?? null} />}
          detail={shown && <DayDetail key={shown.day.id} planned={shown} />}
        />
      </>
    );
  }
  if (chosen) {
    return (
      <>
        <BackLink href="#/rutinas" label="Rutinas" />
        <ScreenHeader
          key={chosen.day.id}
          title={chosen.day.name}
          subtitle={`${formatWeekdays(chosen.day.weekdays)} · ${describeDay(chosen)}`}
        />
        <div className={styles.day}>
          <StartAction planned={chosen} />
          <DayExercises day={chosen.day} />
        </div>
      </>
    );
  }
  return (
    <>
      <ScreenHeader key="list" title="Rutinas" />
      <div className={styles.routines}>
        <DayList snapshot={snapshot} selected={null} />
      </div>
    </>
  );
}

export function RoutinesScreen({ dayId }: { dayId: string | null }) {
  const snapshot = useSnapshot();
  if (snapshot && snapshot.routines.length > 0) {
    return <RoutinesContent snapshot={snapshot} dayId={dayId} />;
  }
  return (
    <>
      <ScreenHeader title="Rutinas" />
      {snapshot ? (
        <EmptyState
          icon="dumbbell"
          title="Sin rutina por ahora"
          detail="Tu coach todavía no te asignó ninguna."
        />
      ) : (
        <NothingPublished />
      )}
    </>
  );
}
