import { type FormEvent, useEffect, useRef, useState } from 'react';
import { normalizeRecoveryCode } from '../../../shared/rules/password';
import type { SecurityState } from '../../../shared/security';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import styles from './NewSecrets.module.css';
import { CodeStep, ConfirmStep, PasswordStep } from './NewSecretsSteps';
import { RecoveryCodeInput } from './RecoveryCodeInput';
import { SecurityLayout } from './SecurityLayout';
import {
  BACK_LABEL,
  CHECKING_LABEL,
  CODE_DESCRIPTION,
  CONFIRM_DESCRIPTION,
  CONTINUE_LABEL,
  EMPTY_SECRETS,
  INCOMPLETE_CODE_MESSAGE,
  messageFrom,
  NEW_CODE_TITLE,
  NEW_CONFIRM_TITLE,
  NEW_PASSWORD_DESCRIPTION,
  NEW_PASSWORD_TITLE,
  type NewSecretsDraft,
  NOTHING_SAVED,
  OLD_CODE_NOTICE,
  OLD_CODE_NOTICE_DETAIL,
  PREPARING_LABEL,
  RECOVERY_CODE_LABEL,
  RECOVERY_DESCRIPTION,
  RECOVERY_TITLE,
  RETRY_LABEL,
  readStatusFrom,
  SAVE_AND_OPEN_LABEL,
  SAVING_LABEL,
  saveLockAfter,
  UNCONFIRMED_SAVE_NOTICE,
  UNLOCK_TIME_LIMIT_MS,
  UNREACHABLE_MESSAGE,
  unlockFailureFrom,
  waitMessage,
  withTimeLimit,
} from './security-view';
import { useCountdown } from './UnlockScreen';

type RecoveryScreenProps = {
  initialWaitSeconds: number;
  onUnlocked: () => void;
  onStateChanged: () => Promise<SecurityState | null>;
  onKeyFileGone: () => void;
  onBack: () => void;
};

type RecoveryStep = 'current-code' | 'password' | 'code' | 'confirm';

const HEADINGS: Record<RecoveryStep, { title: string; description: string }> = {
  'current-code': { title: RECOVERY_TITLE, description: RECOVERY_DESCRIPTION },
  password: { title: NEW_PASSWORD_TITLE, description: NEW_PASSWORD_DESCRIPTION },
  code: { title: NEW_CODE_TITLE, description: CODE_DESCRIPTION },
  confirm: { title: NEW_CONFIRM_TITLE, description: CONFIRM_DESCRIPTION },
};

export function RecoveryScreen({
  initialWaitSeconds,
  onUnlocked,
  onStateChanged,
  onKeyFileGone,
  onBack,
}: RecoveryScreenProps) {
  const [step, setStep] = useState<RecoveryStep>('current-code');
  const [currentCode, setCurrentCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ forCode: string; newCode: string } | null>(null);
  const [secrets, setSecrets] = useState(EMPTY_SECRETS);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lock, setLock] = useState(NOTHING_SAVED);
  const wait = useCountdown(initialWaitSeconds);
  const currentCodeRef = useRef<HTMLInputElement>(null);
  const isBusyRef = useRef(false);
  const isWaiting = wait.seconds > 0;

  useEffect(() => {
    if (step === 'current-code' && !isBusy) currentCodeRef.current?.focus();
  }, [step, isBusy]);

  const change = (next: Partial<NewSecretsDraft>) =>
    setSecrets((current) => ({ ...current, ...next }));

  function goTo(next: RecoveryStep) {
    setMessage(null);
    setStep(next);
  }

  async function runOnce(action: () => Promise<void>) {
    if (isBusyRef.current) return;
    isBusyRef.current = true;
    setIsBusy(true);
    setMessage(null);
    await action();
    isBusyRef.current = false;
    setIsBusy(false);
  }

  async function checkCurrentCode(normalized: string) {
    try {
      const result = await withTimeLimit(
        window.api.startRecovery({ recoveryCode: currentCode }),
        UNLOCK_TIME_LIMIT_MS,
      );
      if (result.ok) {
        setIssued({ forCode: normalized, newCode: result.value.newRecoveryCode });
        change({ isCodeNoted: false, confirmation: '' });
        setStep('password');
        return;
      }
      const failure = unlockFailureFrom(result.errors);
      if (failure.isKeyFileGone) {
        onKeyFileGone();
        return;
      }
      const state = await onStateChanged();
      const waitSeconds = state?.waitSeconds ?? 0;
      wait.start(waitSeconds);
      setMessage(failure.isOnlyWait && waitSeconds > 0 ? null : failure.message);
    } catch {
      setMessage(UNREACHABLE_MESSAGE);
    }
  }

  function submitCurrentCode(event: FormEvent) {
    event.preventDefault();
    const normalized = normalizeRecoveryCode(currentCode);
    if (normalized === null) {
      setCodeError(INCOMPLETE_CODE_MESSAGE);
      currentCodeRef.current?.focus();
      return;
    }
    if (issued?.forCode === normalized) {
      goTo('password');
      return;
    }
    if (isWaiting) return;
    void runOnce(() => checkCurrentCode(normalized));
  }

  function finish() {
    setSecrets(EMPTY_SECRETS);
    setCurrentCode('');
    setIssued(null);
    onUnlocked();
  }

  async function showSaveFailure(failureMessage: string, isAnswered: boolean) {
    const status = await readStatusFrom(() => window.api.getSecurityState());
    if (status === 'unlocked') {
      finish();
      return;
    }
    setLock((previous) => saveLockAfter(previous, { flow: 'recovery', isAnswered, status }));
    setMessage(failureMessage);
    if (status === 'missing-key-file') await onStateChanged();
  }

  async function save() {
    const { password, passwordRepeat, confirmation } = secrets;
    try {
      const result = await withTimeLimit(
        window.api.completeRecovery({
          password,
          passwordRepeat,
          recoveryCodeConfirmation: confirmation,
        }),
        UNLOCK_TIME_LIMIT_MS,
      );
      if (result.ok) {
        finish();
        return;
      }
      await showSaveFailure(messageFrom(result.errors), true);
    } catch {
      await showSaveFailure(UNREACHABLE_MESSAGE, false);
    }
  }

  const isBlockedByWait = isWaiting && step === 'current-code';

  return (
    <SecurityLayout icon="key-round" {...HEADINGS[step]}>
      {isBlockedByWait ? (
        <Notice tone="warning" title={waitMessage(wait.seconds)} />
      ) : (
        message && <Notice tone="error" title={message} />
      )}
      {lock.isLocked && <Notice tone="warning" title={UNCONFIRMED_SAVE_NOTICE} />}
      {step === 'current-code' && (
        <form className={styles.form} onSubmit={submitCurrentCode} noValidate>
          <RecoveryCodeInput
            ref={currentCodeRef}
            label={RECOVERY_CODE_LABEL}
            value={currentCode}
            readOnly={isBusy}
            error={codeError}
            onChange={(value) => {
              setCurrentCode(value);
              setCodeError(null);
            }}
          />
          <div className={styles.actions}>
            <Button onClick={onBack} disabled={isBusy}>
              {BACK_LABEL}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isBusy}
              loadingLabel={CHECKING_LABEL}
              disabled={isWaiting}
            >
              {message ? RETRY_LABEL : CONTINUE_LABEL}
            </Button>
          </div>
        </form>
      )}
      {step === 'password' && (
        <PasswordStep
          secrets={secrets}
          onChange={change}
          onBack={() => goTo('current-code')}
          isBusy={false}
          busyLabel={PREPARING_LABEL}
          submitLabel={CONTINUE_LABEL}
          onContinue={() => goTo('code')}
        />
      )}
      {step === 'code' && issued && (
        <>
          <Notice tone="warning" title={OLD_CODE_NOTICE} detail={OLD_CODE_NOTICE_DETAIL} />
          <CodeStep
            secrets={secrets}
            onChange={change}
            onBack={() => goTo('password')}
            code={issued.newCode}
            onContinue={() => goTo('confirm')}
          />
        </>
      )}
      {step === 'confirm' && issued && (
        <ConfirmStep
          secrets={secrets}
          onChange={change}
          onBack={() => goTo('code')}
          code={issued.newCode}
          isSaving={isBusy}
          isLocked={lock.isLocked}
          saveLabel={message ? RETRY_LABEL : SAVE_AND_OPEN_LABEL}
          savingLabel={SAVING_LABEL}
          onSave={() => void runOnce(save)}
        />
      )}
    </SecurityLayout>
  );
}
