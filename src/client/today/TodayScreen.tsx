import type { DietMeal } from '../../shared/platform/programs';
import type { ClientSnapshot, PublishedDiet } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import { doneMealsOn, firstLineOf, mealsOn } from '../diet/diet-view';
import { MealCheck } from '../diet/MealCheck';
import { formatLongDay, formatTime } from '../format';
import { useClientState, useSnapshot, useToday } from '../shell/client-context';
import { NothingPublished } from '../shell/NothingPublished';
import { ScreenHeader } from '../shell/ScreenHeader';
import { List, Section } from '../ui/Surface';
import { PendingSection } from './PendingSection';
import styles from './TodayScreen.module.css';
import { TrainingCard } from './TrainingCard';

function MealLine({
  diet,
  meal,
  date,
  isDone,
}: {
  diet: PublishedDiet;
  meal: DietMeal;
  date: IsoDate;
  isDone: boolean;
}) {
  return (
    <li className={styles.meal} data-done={isDone || undefined}>
      <a href="#/dieta" className={styles.mealText}>
        <span className={styles.mealName}>
          {meal.name}
          {meal.time && <span className={styles.mealTime}>{formatTime(meal.time)}</span>}
        </span>
        <span className={styles.mealSummary}>{firstLineOf(meal.description)}</span>
      </a>
      <MealCheck diet={diet} meal={meal} date={date} isDone={isDone} />
    </li>
  );
}

function MealsSection({ diet, today }: { diet: PublishedDiet; today: IsoDate }) {
  const { events } = useClientState();
  const meals = mealsOn(diet, today);
  const done = doneMealsOn(events, today);
  const doneCount = meals.filter(({ id }) => done.has(id)).length;
  if (meals.length === 0) return null;
  return (
    <Section title="Comidas" note={`${doneCount} de ${meals.length}`}>
      <List>
        {meals.map((meal) => (
          <MealLine key={meal.id} diet={diet} meal={meal} date={today} isDone={done.has(meal.id)} />
        ))}
      </List>
    </Section>
  );
}

function TodayContent({ snapshot, today }: { snapshot: ClientSnapshot; today: IsoDate }) {
  return (
    <div className={styles.layout}>
      <div className={styles.column}>
        <TrainingCard snapshot={snapshot} today={today} />
        <PendingSection snapshot={snapshot} today={today} />
      </div>
      {snapshot.diet && (
        <div className={styles.column}>
          <MealsSection diet={snapshot.diet} today={today} />
        </div>
      )}
    </div>
  );
}

export function TodayScreen() {
  const snapshot = useSnapshot();
  const today = useToday();
  return (
    <>
      <ScreenHeader title="Hoy" subtitle={formatLongDay(today)} />
      {snapshot ? (
        <TodayContent snapshot={snapshot} today={today} />
      ) : (
        <NothingPublished coachWaits />
      )}
    </>
  );
}
