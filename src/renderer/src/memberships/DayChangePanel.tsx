import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { ContactMembership, DayChange, DayChangePreview } from '../../../shared/membership';
import type { IsoDate } from '../../../shared/rules/date';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
import { Amount } from '../money/Amount';
import styles from './MembershipsSection.module.css';
import {
  BORN_STATUS_LABELS,
  bornStatus,
  CHANGE_DAY_LABEL,
  createdChargesHeading,
  currentDayMessage,
  DAY_CHANGE_UNEXPECTED_MESSAGE,
  DAY_PREVIEW_UNEXPECTED_MESSAGE,
  type DayChangeErrorView,
  dayChangeErrorView,
  dayComparisonLabel,
  EXISTING_CHARGES_UNCHANGED_LABEL,
  NEW_DAY_HINT,
  NEW_DAY_LABEL,
  readDayInput,
} from './membership-day-view';
import { chargeStatusView, formatDueOn, formatPeriod } from './memberships-view';

type DayChangePanelProps = {
  membership: ContactMembership;
  today: IsoDate;
  onCancel: () => void;
  onSaved: (change: DayChange) => void;
  onRejected: (message: string | null) => void;
  onSavingChange: (isSaving: boolean) => void;
};

type PanelError = DayChangeErrorView & { failedStep: 'preview' | 'save' };

export function DayChangePanel({
  membership,
  today,
  onCancel,
  onSaved,
  onRejected,
  onSavingChange,
}: DayChangePanelProps) {
  const [dayText, setDayText] = useState('');
  const [isTouched, setIsTouched] = useState(false);
  const [preview, setPreview] = useState<DayChangePreview | null>(null);
  const [busyStep, setBusyStep] = useState<PanelError['failedStep'] | null>(null);
  const [error, setError] = useState<PanelError | null>(null);
  const [outdatedMessage, setOutdatedMessage] = useState<string | null>(null);
  const isBusyRef = useRef(false);
  const dayFieldRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const input = readDayInput(dayText);
  const unchangedMessage = preview === null ? null : currentDayMessage(preview);
  const confirmable = unchangedMessage === null ? preview : null;

  useEffect(() => {
    dayFieldRef.current?.focus();
  }, []);

  useEffect(() => {
    if (preview !== null) (previewRef.current ?? dayFieldRef.current)?.focus();
  }, [preview]);

  async function runStep(step: PanelError['failedStep'], task: () => Promise<void>) {
    if (isBusyRef.current) return;
    isBusyRef.current = true;
    setBusyStep(step);
    setError(null);
    try {
      await task();
    } finally {
      isBusyRef.current = false;
      setBusyStep(null);
    }
  }

  async function loadPreview(dayOfMonth: number) {
    setPreview(null);
    try {
      const result = await window.api.previewDayChange({
        membershipId: membership.id,
        dayOfMonth,
      });
      if (result.ok) {
        setPreview(result.value);
        return;
      }
      const view = dayChangeErrorView(result.errors, DAY_PREVIEW_UNEXPECTED_MESSAGE);
      setError({ ...view, failedStep: 'preview' });
      onRejected(view.generalMessage);
    } catch {
      setError({
        ...dayChangeErrorView([], DAY_PREVIEW_UNEXPECTED_MESSAGE),
        failedStep: 'preview',
      });
    }
  }

  async function save(shown: DayChangePreview) {
    setOutdatedMessage(null);
    onSavingChange(true);
    try {
      const result = await window.api.updateMembershipDay({
        membershipId: membership.id,
        dayOfMonth: shown.newDay,
        expectedChargeCount: shown.chargeCount,
      });
      if (result.ok) {
        onSaved(result.value);
        return;
      }
      const view = dayChangeErrorView(result.errors, DAY_CHANGE_UNEXPECTED_MESSAGE);
      onRejected(view.generalMessage);
      if (view.isPreviewOutdated) {
        setOutdatedMessage(view.generalMessage);
        await loadPreview(shown.newDay);
        return;
      }
      setError({ ...view, failedStep: 'save' });
    } catch {
      setError({ ...dayChangeErrorView([], DAY_CHANGE_UNEXPECTED_MESSAGE), failedStep: 'save' });
      onRejected(DAY_CHANGE_UNEXPECTED_MESSAGE);
    } finally {
      onSavingChange(false);
    }
  }

  function requestPreview() {
    setIsTouched(true);
    const { day } = input;
    if (day === null) return;
    setOutdatedMessage(null);
    void runStep('preview', () => loadPreview(day));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    requestPreview();
  }

  const shownDayError =
    error?.dayMessage ?? unchangedMessage ?? (isTouched || dayText !== '' ? input.error : null);

  return (
    <form
      className={styles.panel}
      aria-label={`${CHANGE_DAY_LABEL}: ${membership.plan_name}`}
      onSubmit={submit}
      noValidate
    >
      <TextField
        ref={dayFieldRef}
        label={NEW_DAY_LABEL}
        inputMode="numeric"
        autoComplete="off"
        value={dayText}
        hint={NEW_DAY_HINT}
        error={shownDayError}
        readOnly={busyStep !== null}
        onChange={(event) => {
          setDayText(event.target.value);
          setPreview(null);
          setError(null);
          setOutdatedMessage(null);
        }}
      />

      {outdatedMessage !== null && <Notice tone="warning" title={outdatedMessage} />}

      {confirmable !== null && (
        <section
          ref={previewRef}
          className={styles.preview}
          aria-label="Efecto del cambio"
          tabIndex={-1}
        >
          <p>{dayComparisonLabel(confirmable.currentDay, confirmable.newDay)}</p>
          <p>Próxima fecha límite: {formatDueOn(confirmable.nextDueDate, today)}</p>
          <p>{createdChargesHeading(confirmable.chargeCount)}</p>
          {confirmable.createdCharges.length > 0 && (
            <ul>
              {confirmable.createdCharges.map((charge) => {
                const status = bornStatus(charge, today);
                const { tone, icon } = chargeStatusView(status);
                return (
                  <li key={charge.period}>
                    <span>{formatPeriod(charge.period)}</span>
                    <span>Fecha límite: {formatDueOn(charge.dueDate, today)}</span>
                    <Amount money={charge.amount} />
                    <Tag tone={tone} icon={icon}>
                      {BORN_STATUS_LABELS[status]}
                    </Tag>
                  </li>
                );
              })}
            </ul>
          )}
          <p className={styles.muted}>{EXISTING_CHARGES_UNCHANGED_LABEL}</p>
          {confirmable.warning !== null && <Notice tone="warning" title={confirmable.warning} />}
        </section>
      )}

      {error?.generalMessage && (
        <Notice
          tone="error"
          title={error.generalMessage}
          action={
            error.failedStep === 'preview' && (
              <Button icon="refresh-cw" onClick={requestPreview}>
                Reintentar
              </Button>
            )
          }
        />
      )}

      <div className={styles.actions}>
        <Button
          type="submit"
          disabled={input.day === null || busyStep === 'save'}
          isLoading={busyStep === 'preview'}
          loadingLabel="Calculando…"
        >
          Ver efecto
        </Button>
        {confirmable !== null && (
          <Button
            variant="primary"
            isLoading={busyStep === 'save'}
            loadingLabel="Guardando…"
            onClick={() => void runStep('save', () => save(confirmable))}
          >
            Confirmar
          </Button>
        )}
        <Button onClick={onCancel} disabled={busyStep === 'save'}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
