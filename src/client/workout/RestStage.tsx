import { type Ref, useEffect, useRef, useState } from 'react';
import { formatCountdown } from '../format';
import { Button } from '../ui/Button';
import styles from './RestStage.module.css';
import { signalRestEnd } from './rest-signal';
import { REST_STEP_SECONDS, type Rest } from './workout-session';

const TICK_MS = 200;
const RADIUS = 130;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface RestStageProps {
  skipRef: Ref<HTMLButtonElement>;
  rest: Rest;
  onExtend: (seconds: number) => void;
  onFinish: (overdueMs: number | null) => void;
}

export function RestStage({ skipRef, rest, onExtend, onFinish }: RestStageProps) {
  const [now, setNow] = useState(() => Date.now());
  const finishRef = useRef(onFinish);
  const { endsAt, totalMs } = rest;

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    const tick = () => {
      const current = Date.now();
      if (current < endsAt) {
        setNow(current);
        return;
      }
      clearInterval(timer);
      signalRestEnd();
      finishRef.current(current - endsAt);
    };
    const timer = setInterval(tick, TICK_MS);
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [endsAt]);

  const remaining = Math.max(0, endsAt - now);
  const spent = 1 - Math.min(1, remaining / totalMs);

  return (
    <section className={styles.rest} aria-label="Descanso">
      <div className={styles.clock}>
        <svg viewBox="0 0 280 280" aria-hidden="true" focusable="false">
          <circle className={styles.track} cx="140" cy="140" r={RADIUS} />
          <circle
            className={styles.progress}
            cx="140"
            cy="140"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={-CIRCUMFERENCE * spent}
          />
        </svg>
        <div className={styles.reading}>
          <p>Descanso</p>
          <p role="timer" className={styles.time}>
            {formatCountdown(remaining)}
          </p>
        </div>
      </div>
      <div className={styles.controls}>
        <Button onClick={() => onExtend(-REST_STEP_SECONDS)}>−{REST_STEP_SECONDS} s</Button>
        <Button onClick={() => onExtend(REST_STEP_SECONDS)}>+{REST_STEP_SECONDS} s</Button>
      </div>
      <Button ref={skipRef} isBlock isLarge icon="skip-forward" onClick={() => onFinish(null)}>
        Saltar descanso
      </Button>
    </section>
  );
}
