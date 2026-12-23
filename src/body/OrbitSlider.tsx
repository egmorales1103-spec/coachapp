import type { KeyboardEvent, Ref } from 'react';
import styles from './viewer.module.css';

const STEP_DEGREES = 15;

interface OrbitSliderProps {
  ref?: Ref<HTMLInputElement>;
  label: string;
  facing: string;
  onTurnTo: (degrees: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export function OrbitSlider({ ref, label, facing, onTurnTo, onKeyDown }: OrbitSliderProps) {
  return (
    <input
      ref={ref}
      type="range"
      className={styles.orbitSlider}
      min={-180}
      max={180}
      step={STEP_DEGREES}
      defaultValue={0}
      aria-label={label}
      aria-valuetext={facing}
      onChange={(event) => onTurnTo(Number(event.currentTarget.value))}
      onKeyDown={onKeyDown}
    />
  );
}
