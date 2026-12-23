import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { ContactFollowUps } from '../../../shared/follow-up';
import type { Result } from '../../../shared/result';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { TextField } from '../components/TextField';
import styles from './FollowUpSection.module.css';
import {
  COMPLETE_PROMPT,
  DONE_LIST_TITLE,
  EMPTY_FOLLOW_UP_FORM,
  FOLLOW_UP_LOAD_UNEXPECTED_MESSAGE,
  FOLLOW_UP_SAVE_UNEXPECTED_MESSAGE,
  FOLLOW_UP_SAVING_LABEL,
  FOLLOW_UP_SECTION_TITLE,
  type FollowUpFeedback,
  type FollowUpFormValues,
  followUpDraftFrom,
  followUpFeedbackFromErrors,
  followUpFormValuesFrom,
  followUpLoadFailureMessage,
  formatFollowUpDate,
  HEALTH_DATA_NOTICE,
  incompleteDueOnError,
  NO_FOLLOW_UP_FEEDBACK,
  NO_PENDING_FOLLOW_UP_LABEL,
  NOTE_MAX_LENGTH,
  OVERDUE_LABEL,
} from './follow-up-view';

type FollowUpSectionProps = { contactId: number };

type LoadState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; followUps: ContactFollowUps };

type FormMode = 'closed' | 'set' | 'change' | 'complete';

type SavingAction = 'save' | 'complete-with-next' | 'complete-without-next';

export function FollowUpSection({ contactId }: FollowUpSectionProps) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [mode, setMode] = useState<FormMode>('closed');
  const [form, setForm] = useState<FollowUpFormValues>(EMPTY_FOLLOW_UP_FORM);
  const [feedback, setFeedback] = useState<FollowUpFeedback>(NO_FOLLOW_UP_FEEDBACK);
  const [changedElsewhere, setChangedElsewhere] = useState<string | null>(null);
  const [savingAction, setSavingAction] = useState<SavingAction | null>(null);
  const isSavingRef = useRef(false);
  const dueOnInputRef = useRef<HTMLInputElement>(null);

  const loadFollowUps = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const result = await window.api.listFollowUpsForContact({ contactId });
      setLoad(
        result.ok
          ? { status: 'loaded', followUps: result.value }
          : { status: 'failed', message: followUpLoadFailureMessage(result.errors) },
      );
    } catch {
      setLoad({ status: 'failed', message: FOLLOW_UP_LOAD_UNEXPECTED_MESSAGE });
    }
  }, [contactId]);

  useEffect(() => {
    void loadFollowUps();
  }, [loadFollowUps]);

  useEffect(() => {
    if (mode !== 'closed') dueOnInputRef.current?.focus();
  }, [mode]);

  function openForm(nextMode: FormMode, values: FollowUpFormValues) {
    setForm(values);
    setFeedback(NO_FOLLOW_UP_FEEDBACK);
    setChangedElsewhere(null);
    setMode(nextMode);
  }

  function updateField(field: keyof FollowUpFormValues, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function save(action: SavingAction, send: () => Promise<Result<ContactFollowUps>>) {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setSavingAction(action);
    setFeedback(NO_FOLLOW_UP_FEEDBACK);
    try {
      const result = await send();
      if (result.ok) {
        setLoad({ status: 'loaded', followUps: result.value });
        setMode('closed');
        return;
      }
      const nextFeedback = followUpFeedbackFromErrors(result.errors);
      if (nextFeedback.pendingChanged) {
        setMode('closed');
        setChangedElsewhere(nextFeedback.formError);
        void loadFollowUps();
        return;
      }
      setFeedback(nextFeedback);
    } catch {
      setFeedback({ ...NO_FOLLOW_UP_FEEDBACK, formError: FOLLOW_UP_SAVE_UNEXPECTED_MESSAGE });
    } finally {
      isSavingRef.current = false;
      setSavingAction(null);
    }
  }

  function saveNext() {
    void save('save', () => window.api.setNextFollowUp({ contactId, ...followUpDraftFrom(form) }));
  }

  function completeWithNext() {
    void save('complete-with-next', () =>
      window.api.completeFollowUp({ contactId, next: followUpDraftFrom(form) }),
    );
  }

  function completeWithoutNext() {
    void save('complete-without-next', () => window.api.completeFollowUp({ contactId }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingRef.current) return;
    const dueOnInput = dueOnInputRef.current;
    const dueOnError = incompleteDueOnError({
      value: form.dueOn,
      isIncomplete: dueOnInput?.validity.badInput ?? false,
    });
    if (dueOnError !== null) {
      setFeedback({ ...NO_FOLLOW_UP_FEEDBACK, fieldErrors: { dueOn: dueOnError } });
      dueOnInput?.focus();
      return;
    }
    if (mode === 'complete') completeWithNext();
    else saveNext();
  }

  const isSaving = savingAction !== null;

  return (
    <section className={styles.section} aria-labelledby="contact-follow-up-title">
      <h2 id="contact-follow-up-title">{FOLLOW_UP_SECTION_TITLE}</h2>

      {load.status === 'loading' && <p className={styles.muted}>Cargando…</p>}

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={load.message}
          action={
            <Button icon="refresh-cw" onClick={() => void loadFollowUps()}>
              Reintentar
            </Button>
          }
        />
      )}

      {changedElsewhere && <Notice tone="warning" title={changedElsewhere} />}

      {load.status === 'loaded' && mode === 'closed' && (
        <PendingSummary
          followUps={load.followUps}
          onSet={() => openForm('set', EMPTY_FOLLOW_UP_FORM)}
          onChange={(pending) => openForm('change', followUpFormValuesFrom(pending))}
          onComplete={() => openForm('complete', EMPTY_FOLLOW_UP_FORM)}
        />
      )}

      {load.status === 'loaded' && mode !== 'closed' && (
        <>
          {mode === 'complete' && <p className={styles.prompt}>{COMPLETE_PROMPT}</p>}
          {feedback.formError && <Notice tone="error" title={feedback.formError} />}
          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            <TextField
              ref={dueOnInputRef}
              type="date"
              label="Fecha (opcional)"
              error={feedback.fieldErrors.dueOn}
              value={form.dueOn}
              onChange={(event) => updateField('dueOn', event.target.value)}
            />
            <TextField
              label="Nota"
              placeholder="Ej.: Llamar para hablar del plan"
              autoComplete="off"
              maxCharacters={NOTE_MAX_LENGTH}
              error={feedback.fieldErrors.note}
              value={form.note}
              onChange={(event) => updateField('note', event.target.value)}
            />
            <p className={styles.healthNotice}>{HEALTH_DATA_NOTICE}</p>
            <div className={styles.actions}>
              <Button
                type="submit"
                variant="primary"
                isLoading={savingAction === 'save' || savingAction === 'complete-with-next'}
                loadingLabel={FOLLOW_UP_SAVING_LABEL}
                disabled={isSaving}
              >
                {mode === 'complete' ? 'Hecho y fijar el próximo' : 'Guardar'}
              </Button>
              {mode === 'complete' && (
                <Button
                  isLoading={savingAction === 'complete-without-next'}
                  loadingLabel={FOLLOW_UP_SAVING_LABEL}
                  disabled={isSaving}
                  onClick={completeWithoutNext}
                >
                  Hecho, sin próximo
                </Button>
              )}
              <Button disabled={isSaving} onClick={() => setMode('closed')}>
                Cancelar
              </Button>
            </div>
          </form>
        </>
      )}

      {load.status === 'loaded' && load.followUps.done.length > 0 && (
        <div className={styles.done}>
          <h3>{DONE_LIST_TITLE}</h3>
          <ul>
            {load.followUps.done.map((followUp) => (
              <li key={followUp.id}>
                <span className={styles.muted}>{formatFollowUpDate(followUp.done_on)}</span>
                <span>{followUp.note}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

type PendingSummaryProps = {
  followUps: ContactFollowUps;
  onSet: () => void;
  onChange: (pending: NonNullable<ContactFollowUps['pending']>) => void;
  onComplete: () => void;
};

function PendingSummary({ followUps, onSet, onChange, onComplete }: PendingSummaryProps) {
  const { pending } = followUps;
  if (pending === null) {
    return (
      <div className={styles.pending}>
        <p className={styles.muted}>{NO_PENDING_FOLLOW_UP_LABEL}</p>
        <div className={styles.actions}>
          <Button onClick={onSet}>Fijar seguimiento</Button>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.pending}>
      <p className={styles.date}>
        {formatFollowUpDate(pending.due_on)}
        {pending.overdue && <span className={styles.overdue}>{OVERDUE_LABEL}</span>}
      </p>
      <p className={styles.note}>{pending.note}</p>
      <div className={styles.actions}>
        <Button onClick={() => onChange(pending)}>Cambiar</Button>
        <Button onClick={onComplete}>Marcar como hecho</Button>
      </div>
    </div>
  );
}
