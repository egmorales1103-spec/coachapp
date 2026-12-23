import { useState } from 'react';
import { weekdayOf } from '../../shared/platform/programs';
import type { PublishedDiet } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import { formatLongDay, formatTime, weekdayName } from '../format';
import { useClientState, useSnapshot, useToday } from '../shell/client-context';
import { NothingPublished } from '../shell/NothingPublished';
import { ScreenHeader } from '../shell/ScreenHeader';
import { EmptyState } from '../ui/EmptyState';
import { Section } from '../ui/Surface';
import styles from './DietScreen.module.css';
import { doneMealsOn, mealsOn, weekOf } from './diet-view';
import { MealCheck } from './MealCheck';

interface WeekPickerProps {
  today: IsoDate;
  selected: IsoDate;
  onSelect: (date: IsoDate) => void;
}

function WeekPicker({ today, selected, onSelect }: WeekPickerProps) {
  return (
    <fieldset className={styles.week}>
      <legend className="visually-hidden">Día de la semana</legend>
      {weekOf(today).map((date) => (
        <label key={date} className={styles.day} data-today={date === today || undefined}>
          <input
            type="radio"
            name="diet-day"
            checked={date === selected}
            onChange={() => onSelect(date)}
            aria-label={`${formatLongDay(date)}${date === today ? ', hoy' : ''}`}
          />
          <span aria-hidden="true">{weekdayName(weekdayOf(date)).slice(0, 3)}</span>
          <span aria-hidden="true" className={styles.dayNumber}>
            {Number(date.slice(8))}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function DietDay({ diet, date, today }: { diet: PublishedDiet; date: IsoDate; today: IsoDate }) {
  const { events } = useClientState();
  const meals = mealsOn(diet, date);
  const done = doneMealsOn(events, date);
  const doneCount = meals.filter(({ id }) => done.has(id)).length;
  const isFuture = date > today;
  if (meals.length === 0) {
    return (
      <EmptyState
        icon="utensils"
        title="Sin comidas este día"
        detail="Tu coach no dejó comidas para este día. Elegí otro arriba."
      />
    );
  }
  return (
    <Section
      title={date === today ? 'Hoy' : formatLongDay(date)}
      note={isFuture ? null : `${doneCount} de ${meals.length}`}
    >
      <ol className={styles.meals}>
        {meals.map((meal) => (
          <li key={meal.id} className={styles.meal}>
            <div className={styles.mealHeader}>
              <div>
                <h3 className={styles.mealName}>{meal.name}</h3>
                {meal.time && <p className={styles.time}>{formatTime(meal.time)}</p>}
              </div>
              {!isFuture && (
                <MealCheck diet={diet} meal={meal} date={date} isDone={done.has(meal.id)} />
              )}
            </div>
            <p className={styles.description}>{meal.description}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function DietScreen() {
  const snapshot = useSnapshot();
  const today = useToday();
  const [chosen, setChosen] = useState<IsoDate | null>(null);
  const selected = chosen && weekOf(today).includes(chosen) ? chosen : today;
  const diet = snapshot?.diet;
  return (
    <>
      <ScreenHeader title="Dieta" subtitle={diet?.name} />
      {!snapshot && <NothingPublished />}
      {snapshot && !diet && (
        <EmptyState
          icon="utensils"
          title="Sin dieta por ahora"
          detail="Tu coach todavía no te asignó una."
        />
      )}
      {diet && (
        <>
          <WeekPicker today={today} selected={selected} onSelect={setChosen} />
          <div className={styles.layout} data-guided={diet.body.guidance !== '' || undefined}>
            {diet.body.guidance && (
              <section className={styles.guidance} aria-labelledby="guidance-title">
                <h2 id="guidance-title">Indicaciones de tu coach</h2>
                <p className={styles.description}>{diet.body.guidance}</p>
              </section>
            )}
            <DietDay diet={diet} date={selected} today={today} />
          </div>
        </>
      )}
    </>
  );
}
