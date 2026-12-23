import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { PlanDraft } from '../../../shared/ipc';
import type { Plan } from '../../../shared/plan';
import type { Result } from '../../../shared/result';
import { PLAN_NAME_MAX_LENGTH } from '../../../shared/rules/plan';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { TextField } from '../components/TextField';
import styles from './PlanForm.module.css';
import {
  EXISTING_MEMBERSHIPS_KEEP_PRICE,
  NO_PLAN_FEEDBACK,
  PLAN_NAME_HINT,
  PLAN_PRICE_HINT,
  PLAN_PRICE_LABEL,
  PLAN_SAVE_UNEXPECTED_MESSAGE,
  type PlanFormFeedback,
  type PlanFormValues,
  planFeedbackFromErrors,
  planFieldToFocus,
  planSubmissionFrom,
} from './plans-view';

type PlanFormProps = {
  title: string;
  initialValues: PlanFormValues;
  submit: (draft: PlanDraft) => Promise<Result<Plan>>;
  onSaved: (plan: Plan) => Promise<void> | void;
  onCancel: () => void;
  isEditing: boolean;
};

export function PlanForm({
  title,
  initialValues,
  submit,
  onSaved,
  onCancel,
  isEditing,
}: PlanFormProps) {
  const [form, setForm] = useState<PlanFormValues>(initialValues);
  const [feedback, setFeedback] = useState<PlanFormFeedback>(NO_PLAN_FEEDBACK);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  function showFeedback(nextFeedback: PlanFormFeedback) {
    setFeedback(nextFeedback);
    const fieldRef = planFieldToFocus(nextFeedback) === 'price' ? priceInputRef : nameInputRef;
    fieldRef.current?.focus();
  }

  async function savePlan() {
    if (isSavingRef.current) return;
    const submission = planSubmissionFrom(form);
    if (!submission.ok) {
      showFeedback(submission.feedback);
      return;
    }
    isSavingRef.current = true;
    setIsSaving(true);
    setFeedback(NO_PLAN_FEEDBACK);
    let failure: PlanFormFeedback | null = null;
    try {
      const result = await submit(submission.draft);
      if (result.ok) await onSaved(result.value);
      else failure = planFeedbackFromErrors(result.errors, PLAN_SAVE_UNEXPECTED_MESSAGE);
    } catch {
      failure = { ...NO_PLAN_FEEDBACK, formError: PLAN_SAVE_UNEXPECTED_MESSAGE };
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
    if (failure) showFeedback(failure);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void savePlan();
  }

  return (
    <section className={styles.panel} aria-labelledby="plan-form-title">
      <h2 id="plan-form-title" className={styles.title}>
        {title}
      </h2>
      {isEditing && <Notice tone="warning" title={EXISTING_MEMBERSHIPS_KEEP_PRICE} />}
      {feedback.formError && <Notice tone="error" title={feedback.formError} />}
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextField
          ref={nameInputRef}
          label="Nombre del plan"
          placeholder="Ej.: Mensual"
          autoComplete="off"
          maxCharacters={PLAN_NAME_MAX_LENGTH}
          hint={PLAN_NAME_HINT}
          error={feedback.fieldErrors.name}
          value={form.name}
          onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
        />
        <TextField
          ref={priceInputRef}
          label={PLAN_PRICE_LABEL}
          placeholder="Ej.: 25 000"
          autoComplete="off"
          inputMode="numeric"
          hint={PLAN_PRICE_HINT}
          error={feedback.fieldErrors.price}
          value={form.price}
          onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
        />
        <Button type="submit" variant="primary" isLoading={isSaving} loadingLabel="Guardando…">
          Guardar
        </Button>
        <Button onClick={onCancel} disabled={isSaving}>
          Cancelar
        </Button>
      </form>
    </section>
  );
}
