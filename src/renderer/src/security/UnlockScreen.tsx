import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { SecurityState } from '../../../shared/security';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { PasswordField } from './PasswordFields';
import { SecurityLayout } from './SecurityLayout';
import {
  CHECKING_LABEL,
  FORGOT_LABEL,
  PASSWORD_LABEL,
  PASSWORD_REQUIRED_MESSAGE,
  RETRY_LABEL,
  secondsLeft,
  UNLOCK_DESCRIPTION,
  UNLOCK_LABEL,
  UNLOCK_TIME_LIMIT_MS,
  UNLOCK_TITLE,
  UNREACHABLE_FAILURE,
  type UnlockFailure,
  unlockFailureFrom,
  waitMessage,
  withTimeLimit,
} from './security-view';
import styles from './UnlockScreen.module.css';

type UnlockScreenProps = {
  initialWaitSeconds: number;
  onUnlocked: () => void;
  onStateChanged: () => Promise<SecurityState | null>;
  onKeyFileGone: () => void;
  onForgot: () => void;
};

export function useCountdown(initialSeconds: number) {
  const [blockedUntil, setBlockedUntil] = useState(() => Date.now() + initialSeconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  const seconds = secondsLeft(blockedUntil, now);

  useEffect(() => {
    if (seconds === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [seconds]);

  function start(waitSeconds: number) {
    const startedAt = Date.now();
    setNow(startedAt);
    setBlockedUntil(startedAt + waitSeconds * 1000);
  }

  return { seconds, start };
}

export function UnlockScreen({
  initialWaitSeconds,
  onUnlocked,
  onStateChanged,
  onKeyFileGone,
  onForgot,
}: UnlockScreenProps) {
  const [password, setPassword] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [failure, setFailure] = useState<UnlockFailure | null>(null);
  const [isMissingPassword, setIsMissingPassword] = useState(false);
  const wait = useCountdown(initialWaitSeconds);
  const inputRef = useRef<HTMLInputElement>(null);
  const isCheckingRef = useRef(false);
  const isWaiting = wait.seconds > 0;

  useEffect(() => {
    if (!isChecking) inputRef.current?.focus();
  }, [isChecking]);

  async function showFailure(next: UnlockFailure) {
    if (next.clearsPassword) setPassword('');
    if (next.isKeyFileGone) {
      setPassword('');
      onKeyFileGone();
      return;
    }
    const state = await onStateChanged();
    const waitSeconds = state?.waitSeconds ?? 0;
    wait.start(waitSeconds);
    setFailure(next.isOnlyWait && waitSeconds > 0 ? null : next);
  }

  async function unlock() {
    try {
      const result = await withTimeLimit(window.api.unlock({ password }), UNLOCK_TIME_LIMIT_MS);
      if (result.ok) {
        setPassword('');
        onUnlocked();
        return;
      }
      await showFailure(unlockFailureFrom(result.errors));
    } catch {
      setFailure(UNREACHABLE_FAILURE);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isCheckingRef.current || isWaiting) return;
    if (password === '') {
      setIsMissingPassword(true);
      inputRef.current?.focus();
      return;
    }
    isCheckingRef.current = true;
    setIsChecking(true);
    setFailure(null);
    await unlock();
    isCheckingRef.current = false;
    setIsChecking(false);
  }

  return (
    <SecurityLayout icon="lock" title={UNLOCK_TITLE} description={UNLOCK_DESCRIPTION}>
      {isWaiting ? (
        <Notice tone="warning" title={waitMessage(wait.seconds)} />
      ) : (
        failure && <Notice tone="error" title={failure.message} />
      )}
      <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
        <PasswordField
          ref={inputRef}
          label={PASSWORD_LABEL}
          value={password}
          readOnly={isChecking}
          error={isMissingPassword ? PASSWORD_REQUIRED_MESSAGE : null}
          onChange={(event) => {
            setPassword(event.target.value);
            setIsMissingPassword(false);
          }}
        />
        <Button
          type="submit"
          variant="primary"
          isLoading={isChecking}
          loadingLabel={CHECKING_LABEL}
          disabled={isWaiting}
        >
          {failure?.isRetryable ? RETRY_LABEL : UNLOCK_LABEL}
        </Button>
      </form>
      <Button onClick={onForgot} disabled={isChecking}>
        {FORGOT_LABEL}
      </Button>
    </SecurityLayout>
  );
}
