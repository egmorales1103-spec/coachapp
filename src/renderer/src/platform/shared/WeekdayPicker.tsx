import styles from './WeekdayPicker.module.css';
import { toggleWeekday, WEEKDAYS } from './weekdays-view';

type WeekdayPickerProps = {
  label: string;
  isLabelHidden?: boolean;
  value: readonly number[];
  onChange: (weekdays: number[]) => void;
  hint?: string;
  isSingle?: boolean;
};

export function WeekdayPicker({
  label,
  isLabelHidden = false,
  value,
  onChange,
  hint,
  isSingle = false,
}: WeekdayPickerProps) {
  return (
    <fieldset className={styles.picker}>
      <legend className={isLabelHidden ? styles.hidden : styles.legend}>{label}</legend>
      <div className={styles.days}>
        {WEEKDAYS.map(({ id, letter, name }) => (
          <button
            key={id}
            type="button"
            className={styles.day}
            aria-pressed={value.includes(id)}
            aria-label={name}
            title={name}
            onClick={() => onChange(isSingle ? [id] : toggleWeekday(value, id))}
          >
            {letter}
          </button>
        ))}
      </div>
      {hint && <p className={styles.hint}>{hint}</p>}
    </fieldset>
  );
}
