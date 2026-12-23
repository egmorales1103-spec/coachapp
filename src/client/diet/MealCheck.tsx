import type { DietMeal } from '../../shared/platform/programs';
import type { PublishedDiet } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import { useServices } from '../shell/client-context';
import { Icon } from '../ui/Icon';
import { nextChangeAt } from './diet-view';
import styles from './MealCheck.module.css';

interface MealCheckProps {
  diet: PublishedDiet;
  meal: DietMeal;
  date: IsoDate;
  isDone: boolean;
}

export function MealCheck({ diet, meal, date, isDone }: MealCheckProps) {
  const { store } = useServices();
  const toggle = () =>
    store.record({
      type: 'meal-check',
      id: crypto.randomUUID(),
      dietId: diet.id,
      mealId: meal.id,
      mealName: meal.name,
      checkedOn: date,
      isDone: !isDone,
      changedAt: nextChangeAt(store.getState().events, {
        mealId: meal.id,
        date,
        now: new Date(),
      }),
    });
  return (
    <button
      type="button"
      className={styles.check}
      aria-pressed={isDone}
      aria-label={`${meal.name}: ${isDone ? 'hecha' : 'marcar como hecha'}`}
      onClick={() => void toggle()}
    >
      <span className={styles.circle}>
        <Icon name="check" size={18} />
      </span>
    </button>
  );
}
