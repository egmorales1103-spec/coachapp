import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import styles from './NewSecrets.module.css';
import { PasswordField } from './PasswordFields';
import { RecoveryCodeDisplay } from './RecoveryCodeDisplay';
import { RecoveryCodeInput } from './RecoveryCodeInput';
import {
  BACK_LABEL,
  CODE_NOTED_LABEL,
  CONFIRM_CODE_LABEL,
  CONTINUE_LABEL,
  codeFeedbackFrom,
  type NewSecretsDraft,
  PASSWORD_LABEL,
  PASSWORD_RULE,
  type PasswordProblem,
  passwordProblemFrom,
  REPEAT_PASSWORD_LABEL,
} from './security-view';

type StepProps = {
  secrets: NewSecretsDraft;
  onChange: (change: Partial<NewSecretsDraft>) => void;
  onBack: () => void;
};

function StepForm({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {children}
    </form>
  );
}

type PasswordStepProps = StepProps & {
  isBusy: boolean;
  busyLabel: string;
  submitLabel: string;
  onContinue: () => void;
};

export function PasswordStep({
  secrets,
  onChange,
  onBack,
  isBusy,
  busyLabel,
  submitLabel,
  onContinue,
}: PasswordStepProps) {
  const [problem, setProblem] = useState<PasswordProblem | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isBusy) passwordRef.current?.focus();
  }, [isBusy]);

  function accept() {
    const found = passwordProblemFrom(secrets.password, secrets.passwordRepeat);
    setProblem(found);
    if (!found) {
      onContinue();
      return;
    }
    (found.field === 'password' ? passwordRef : repeatRef).current?.focus();
  }

  return (
    <StepForm onSubmit={accept}>
      <PasswordField
        ref={passwordRef}
        label={PASSWORD_LABEL}
        hint={PASSWORD_RULE}
        value={secrets.password}
        readOnly={isBusy}
        error={problem?.field === 'password' ? problem.message : null}
        onChange={(event) => {
          onChange({ password: event.target.value });
          setProblem(null);
        }}
      />
      <PasswordField
        ref={repeatRef}
        label={REPEAT_PASSWORD_LABEL}
        value={secrets.passwordRepeat}
        readOnly={isBusy}
        error={problem?.field === 'passwordRepeat' ? problem.message : null}
        onChange={(event) => {
          onChange({ passwordRepeat: event.target.value });
          setProblem(null);
        }}
      />
      <div className={styles.actions}>
        <Button onClick={onBack} disabled={isBusy}>
          {BACK_LABEL}
        </Button>
        <Button type="submit" variant="primary" isLoading={isBusy} loadingLabel={busyLabel}>
          {submitLabel}
        </Button>
      </div>
    </StepForm>
  );
}

type CodeStepProps = StepProps & { code: string; onContinue: () => void };

export function CodeStep({ secrets, onChange, onBack, code, onContinue }: CodeStepProps) {
  const notedRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    notedRef.current?.focus();
  }, []);

  return (
    <StepForm
      onSubmit={() => {
        if (secrets.isCodeNoted) onContinue();
      }}
    >
      <RecoveryCodeDisplay code={code} />
      <label className={styles.noted}>
        <input
          ref={notedRef}
          type="checkbox"
          checked={secrets.isCodeNoted}
          onChange={(event) => onChange({ isCodeNoted: event.target.checked })}
        />
        {CODE_NOTED_LABEL}
      </label>
      <div className={styles.actions}>
        <Button onClick={onBack}>{BACK_LABEL}</Button>
        <Button type="submit" variant="primary" disabled={!secrets.isCodeNoted}>
          {CONTINUE_LABEL}
        </Button>
      </div>
    </StepForm>
  );
}

type ConfirmStepProps = StepProps & {
  code: string;
  isSaving: boolean;
  isLocked: boolean;
  saveLabel: string;
  savingLabel: string;
  onSave: () => void;
};

export function ConfirmStep({
  secrets,
  onChange,
  onBack,
  code,
  isSaving,
  isLocked,
  saveLabel,
  savingLabel,
  onSave,
}: ConfirmStepProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const feedback = codeFeedbackFrom(secrets.confirmation, code);

  useEffect(() => {
    if (!isSaving) inputRef.current?.focus();
  }, [isSaving]);

  return (
    <StepForm
      onSubmit={() => {
        if (feedback.isMatch) onSave();
      }}
    >
      <RecoveryCodeInput
        ref={inputRef}
        label={CONFIRM_CODE_LABEL}
        value={secrets.confirmation}
        readOnly={isSaving || isLocked}
        hint={feedback.hint ?? undefined}
        error={feedback.error}
        onChange={(confirmation) => onChange({ confirmation })}
      />
      <div className={styles.actions}>
        {!isLocked && (
          <Button onClick={onBack} disabled={isSaving}>
            {BACK_LABEL}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          isLoading={isSaving}
          loadingLabel={savingLabel}
          disabled={!feedback.isMatch}
        >
          {saveLabel}
        </Button>
      </div>
    </StepForm>
  );
}
