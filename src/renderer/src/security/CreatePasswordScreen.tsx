import { useEffect, useRef, useState } from 'react';
import type { SecurityState } from '../../../shared/security';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { CodeStep, ConfirmStep, PasswordStep } from './NewSecretsSteps';
import { SecurityLayout } from './SecurityLayout';
import {
  CODE_DESCRIPTION,
  CONFIRM_DESCRIPTION,
  CONTINUE_LABEL,
  CREATE_CODE_TITLE,
  CREATE_CONFIRM_TITLE,
  CREATE_INTRO_DESCRIPTION,
  CREATE_INTRO_TITLE,
  CREATE_LOSS_NOTICE,
  CREATE_PASSWORD_TITLE,
  EMPTY_SECRETS,
  messageFrom,
  NEW_PASSWORD_DESCRIPTION,
  type NewSecretsDraft,
  PREPARING_LABEL,
  PROTECT_EXISTING_NOTICE,
  PROTECT_LABEL,
  PROTECTING_LABEL,
  RETRY_LABEL,
  SECRETS_SAVED_NOTICE,
  START_LABEL,
  STATE_TIME_LIMIT_MS,
  UNLOCK_TIME_LIMIT_MS,
  UNREACHABLE_MESSAGE,
  withTimeLimit,
} from './security-view';

type CreatePasswordScreenProps = {
  protectsExistingData: boolean;
  onUnlocked: () => void;
};

type CreationStep = 'intro' | 'password' | 'code' | 'confirm';

const HEADINGS: Record<CreationStep, { title: string; description: string }> = {
  intro: { title: CREATE_INTRO_TITLE, description: CREATE_INTRO_DESCRIPTION },
  password: { title: CREATE_PASSWORD_TITLE, description: NEW_PASSWORD_DESCRIPTION },
  code: { title: CREATE_CODE_TITLE, description: CODE_DESCRIPTION },
  confirm: { title: CREATE_CONFIRM_TITLE, description: CONFIRM_DESCRIPTION },
};

async function readStatus(): Promise<SecurityState['status'] | null> {
  try {
    const result = await withTimeLimit(window.api.getSecurityState(), STATE_TIME_LIMIT_MS);
    return result.ok ? result.value.status : null;
  } catch {
    return null;
  }
}

export function CreatePasswordScreen({
  protectsExistingData,
  onUnlocked,
}: CreatePasswordScreenProps) {
  const [step, setStep] = useState<CreationStep>('intro');
  const [secrets, setSecrets] = useState(EMPTY_SECRETS);
  const [code, setCode] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isKeySaved, setIsKeySaved] = useState(false);
  const isBusyRef = useRef(false);
  const startRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (step === 'intro') startRef.current?.focus();
  }, [step]);

  const change = (next: Partial<NewSecretsDraft>) =>
    setSecrets((current) => ({ ...current, ...next }));

  function goTo(next: CreationStep) {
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

  async function prepareCode() {
    if (code !== null) {
      goTo('code');
      return;
    }
    try {
      const result = await withTimeLimit(window.api.startPasswordCreation(), STATE_TIME_LIMIT_MS);
      if (!result.ok) {
        setMessage(messageFrom(result.errors));
        return;
      }
      setCode(result.value.recoveryCode);
      setStep('code');
    } catch {
      setMessage(UNREACHABLE_MESSAGE);
    }
  }

  function finish() {
    setSecrets(EMPTY_SECRETS);
    setCode(null);
    onUnlocked();
  }

  async function showSaveFailure(failureMessage: string) {
    const status = await readStatus();
    if (status === 'unlocked') {
      finish();
      return;
    }
    if (status !== null) setIsKeySaved(status === 'unlock');
    setMessage(failureMessage);
  }

  async function save() {
    const { password, passwordRepeat, confirmation } = secrets;
    try {
      const request = isKeySaved
        ? window.api.unlock({ password })
        : window.api.createPassword({
            password,
            passwordRepeat,
            recoveryCodeConfirmation: confirmation,
          });
      const result = await withTimeLimit(request, UNLOCK_TIME_LIMIT_MS);
      if (result.ok) {
        finish();
        return;
      }
      await showSaveFailure(messageFrom(result.errors));
    } catch {
      await showSaveFailure(UNREACHABLE_MESSAGE);
    }
  }

  return (
    <SecurityLayout icon="lock" {...HEADINGS[step]}>
      {message && <Notice tone="error" title={message} />}
      {isKeySaved && <Notice tone="warning" title={SECRETS_SAVED_NOTICE} />}
      {step === 'intro' && (
        <>
          <Notice tone="warning" title={CREATE_LOSS_NOTICE} />
          {protectsExistingData && <Notice tone="warning" title={PROTECT_EXISTING_NOTICE} />}
          <Button ref={startRef} variant="primary" onClick={() => goTo('password')}>
            {START_LABEL}
          </Button>
        </>
      )}
      {step === 'password' && (
        <PasswordStep
          secrets={secrets}
          onChange={change}
          onBack={() => goTo('intro')}
          isBusy={isBusy}
          busyLabel={PREPARING_LABEL}
          submitLabel={message ? RETRY_LABEL : CONTINUE_LABEL}
          onContinue={() => void runOnce(prepareCode)}
        />
      )}
      {step === 'code' && code !== null && (
        <CodeStep
          secrets={secrets}
          onChange={change}
          onBack={() => goTo('password')}
          code={code}
          onContinue={() => goTo('confirm')}
        />
      )}
      {step === 'confirm' && code !== null && (
        <ConfirmStep
          secrets={secrets}
          onChange={change}
          onBack={() => goTo('code')}
          code={code}
          isSaving={isBusy}
          isLocked={isKeySaved}
          saveLabel={message ? RETRY_LABEL : PROTECT_LABEL}
          savingLabel={PROTECTING_LABEL}
          onSave={() => void runOnce(save)}
        />
      )}
    </SecurityLayout>
  );
}
