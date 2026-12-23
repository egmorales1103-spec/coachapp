import { useId } from 'react';
import styles from './Switch.module.css';

type SwitchProps = {
  label: string;
  detail: string;
  isOn: boolean;
  isBusy?: boolean;
  onChange: (isOn: boolean) => void;
};

export function Switch({ label, detail, isOn, isBusy = false, onChange }: SwitchProps) {
  const id = useId();

  return (
    <div className={styles.row}>
      <div className={styles.text}>
        <span id={`${id}-label`} className={styles.label}>
          {label}
        </span>
        <span id={`${id}-detail`} className={styles.detail}>
          {detail}
        </span>
      </div>
      <button
        type="button"
        role="switch"
        className={styles.track}
        aria-checked={isOn}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-detail`}
        aria-busy={isBusy || undefined}
        aria-disabled={isBusy || undefined}
        onClick={() => {
          if (!isBusy) onChange(!isOn);
        }}
      >
        <span className={styles.thumb} />
      </button>
    </div>
  );
}
