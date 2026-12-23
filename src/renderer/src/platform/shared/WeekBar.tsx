import styles from './WeekBar.module.css';
import { WEEKDAYS, weekdaysLabel } from './weekdays-view';

type WeekBarProps = { weekdays: readonly number[]; whenEmpty: string };

export function WeekBar({ weekdays, whenEmpty }: WeekBarProps) {
  return (
    <div className={styles.week} role="img" aria-label={weekdaysLabel(weekdays, whenEmpty)}>
      {WEEKDAYS.map(({ id, letter }) => (
        <span key={id} className={styles.day} data-used={weekdays.includes(id) || undefined}>
          {letter}
        </span>
      ))}
    </div>
  );
}
