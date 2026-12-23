import type { MealCompliance } from '../../../../shared/platform/coach-ipc';
import type { IsoDate } from '../../../../shared/rules/date';
import { mealStrip, mealTotalLabel } from './client-space-view';
import styles from './MealStrip.module.css';

type MealStripProps = { meals: readonly MealCompliance[]; today: IsoDate };

export function MealStrip({ meals, today }: MealStripProps) {
  const days = mealStrip(meals, today);

  return (
    <div className={styles.meals}>
      <p className={styles.total}>{mealTotalLabel(days)}</p>
      <ol className={styles.strip}>
        {days.map((day) => (
          <li
            key={day.date}
            className={styles.day}
            title={day.description}
            data-today={day.isToday || undefined}
          >
            <span className={styles.spoken}>{day.description}</span>
            <span className={styles.letter} aria-hidden="true">
              {day.letter}
            </span>
            <span
              className={styles.bar}
              data-empty={day.planned === 0 || undefined}
              aria-hidden="true"
            >
              <span className={styles.fill} style={{ blockSize: `${day.share * 100}%` }} />
            </span>
            <span className={styles.number} aria-hidden="true">
              {day.dayOfMonth}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
