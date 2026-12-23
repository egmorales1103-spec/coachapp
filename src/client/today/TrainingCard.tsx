import { weekdayOf } from '../../shared/platform/programs';
import type { ClientSnapshot } from '../../shared/platform/snapshot';
import { addDays, type IsoDate } from '../../shared/rules/date';
import { capitalize, countOf, formatDay, weekdayName } from '../format';
import { useClientState } from '../shell/client-context';
import { goTo } from '../shell/route';
import { Button } from '../ui/Button';
import { LinkRow } from '../ui/Row';
import { List } from '../ui/Surface';
import { useStartWorkout } from '../workout/use-start-workout';
import { estimatedMinutes } from '../workout/workout-history';
import { plannedSets, stageOf, type WorkoutSession } from '../workout/workout-session';
import styles from './TrainingCard.module.css';
import { nextTraining, type PlannedDay, trainingToday } from './today-view';

export const describeDay = ({ day }: PlannedDay): string =>
  [
    countOf(day.exercises.length, 'ejercicio', 'ejercicios'),
    countOf(plannedSets(day.exercises), 'serie', 'series'),
    `unos\u00a0${estimatedMinutes(day.exercises)}\u00a0min`,
  ].join(' · ');

function InProgress({ session, today }: { session: WorkoutSession; today: IsoDate }) {
  const total = plannedSets(session.entries);
  const done = session.sets.length;
  const isFinished = stageOf(session) === 'summary';
  const startedOn =
    session.performedOn === today
      ? 'A medias'
      : `A medias desde ${formatDay(session.performedOn, today)}`;
  return (
    <section className={styles.card} aria-labelledby="training-title">
      <p className={styles.kicker}>{isFinished ? 'Falta guardarlo' : startedOn}</p>
      <h2 id="training-title" className={styles.name}>
        {session.dayName}
      </h2>
      <p className={styles.facts}>
        {done} de {total} series
      </p>
      <progress className={styles.progress} value={done} max={total} aria-label="Series hechas" />
      <Button variant="primary" isBlock isLarge icon="play" onClick={() => goTo('entrenar')}>
        Continuar
      </Button>
    </section>
  );
}

function Waiting({ planned }: { planned: PlannedDay }) {
  const start = useStartWorkout();
  return (
    <section className={styles.card} aria-labelledby="training-title">
      <p className={styles.kicker}>Te toca entrenar</p>
      <h2 id="training-title" className={styles.name}>
        {planned.day.name}
      </h2>
      <p className={styles.facts}>{describeDay(planned)}</p>
      <Button variant="primary" isBlock isLarge icon="play" onClick={() => start(planned)}>
        Empezar
      </Button>
      <a className={styles.look} href={`#/rutinas/${planned.day.id}`}>
        Ver los ejercicios
      </a>
    </section>
  );
}

function describeNext(snapshot: ClientSnapshot, today: IsoDate): string | null {
  const next = nextTraining(snapshot, today);
  if (!next) return null;
  const when =
    next.date === addDays(today, 1) ? 'mañana' : `el ${weekdayName(weekdayOf(next.date))}`;
  return `${capitalize(when)} te toca ${next.planned.day.name}.`;
}

function Free({ snapshot, today }: { snapshot: ClientSnapshot; today: IsoDate }) {
  const { events } = useClientState();
  const { finished } = trainingToday(snapshot, events, today);
  const [last] = finished;
  const next = describeNext(snapshot, today);
  if (snapshot.routines.length === 0) {
    return (
      <section className={styles.card} aria-labelledby="training-title">
        <h2 id="training-title" className={styles.name}>
          Sin rutina por ahora
        </h2>
        <p className={styles.facts}>Tu coach todavía no te asignó ninguna.</p>
      </section>
    );
  }
  if (!last && next === null) {
    return (
      <section className={styles.card} aria-labelledby="training-title">
        <p className={styles.kicker}>Sin días fijos</p>
        <h2 id="training-title" className={styles.name}>
          Entrená cuando querás
        </h2>
        <p className={styles.facts}>Tu coach no puso días en tu rutina.</p>
        <Button variant="primary" isBlock isLarge icon="dumbbell" onClick={() => goTo('rutinas')}>
          Elegir entrenamiento
        </Button>
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby="training-title">
      <p className={styles.kicker}>{last ? 'Entrenamiento hecho' : 'No hay entrenamiento'}</p>
      <h2 id="training-title" className={styles.name}>
        {last ? last.dayName : 'Hoy descansás'}
      </h2>
      <p className={styles.facts}>
        {last ? `${last.sets.length} de ${last.plannedSets} series. ` : ''}
        {next ?? 'Tu rutina no tiene días fijos.'}
      </p>
      <Button isBlock onClick={() => goTo('rutinas')}>
        {last ? 'Ver mis rutinas' : 'Entrenar de todos modos'}
      </Button>
    </section>
  );
}

export function TrainingCard({ snapshot, today }: { snapshot: ClientSnapshot; today: IsoDate }) {
  const { workout, events } = useClientState();
  const { waiting } = trainingToday(snapshot, events, today);
  const main = workout ? null : waiting[0];
  const others = waiting.filter(({ day }) => day.id !== (workout?.dayId ?? main?.day.id));
  return (
    <div className={styles.training}>
      {workout && <InProgress session={workout} today={today} />}
      {main && <Waiting planned={main} />}
      {!workout && !main && <Free snapshot={snapshot} today={today} />}
      {others.length > 0 && (
        <List>
          {others.map((planned) => (
            <LinkRow
              key={planned.day.id}
              href={`#/rutinas/${planned.day.id}`}
              title={planned.day.name}
              detail={`También hoy · ${describeDay(planned)}`}
            />
          ))}
        </List>
      )}
    </div>
  );
}
