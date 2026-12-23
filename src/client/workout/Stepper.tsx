import { useId, useState } from 'react';
import { Icon } from '../ui/Icon';
import styles from './Stepper.module.css';

interface StepperProps {
  label: string;
  text: string;
  hint: string | null;
  inputMode: 'numeric' | 'decimal';
  decreaseLabel: string;
  increaseLabel: string;
  canDecrease: boolean;
  onStep: (direction: 1 | -1) => void;
  onType: (text: string) => void;
}

export function Stepper({
  label,
  text,
  hint,
  inputMode,
  decreaseLabel,
  increaseLabel,
  canDecrease,
  onStep,
  onType,
}: StepperProps) {
  const fieldId = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const step = (direction: 1 | -1) => {
    setTyped(null);
    onStep(direction);
  };
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        className={styles.button}
        aria-label={decreaseLabel}
        disabled={!canDecrease}
        onClick={() => step(-1)}
      >
        <Icon name="minus" size={26} />
      </button>
      <div className={styles.center}>
        <label htmlFor={fieldId}>{label}</label>
        <input
          id={fieldId}
          className={styles.value}
          value={typed ?? text}
          placeholder="–"
          inputMode={inputMode}
          autoComplete="off"
          enterKeyHint="done"
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setTyped(event.target.value);
            onType(event.target.value);
          }}
          onBlur={() => setTyped(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        {hint && <span className={styles.hint}>{hint}</span>}
      </div>
      <button
        type="button"
        className={styles.button}
        aria-label={increaseLabel}
        onClick={() => step(1)}
      >
        <Icon name="plus" size={26} />
      </button>
    </div>
  );
}
