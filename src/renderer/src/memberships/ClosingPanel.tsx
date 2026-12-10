import { type FormEvent, useEffect, useRef, useState } from 'react';
import type {
  ClosingDebt,
  ClosingPreview,
  ContactCharge,
  ContactMembership,
  MembershipClosing,
} from '../../../shared/membership';
import type { IsoDate } from '../../../shared/rules/date';
import { REASON_LABEL, reasonCounterLabel, reasonError } from '../charges/charges-view';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
import { Amount } from '../money/Amount';
import styles from './MembershipsSection.module.css';
import {
  CLOSE_LABEL,
  CLOSED_ON_LABEL,
  CLOSING_PREVIEW_UNEXPECTED_MESSAGE,
  CLOSING_UNEXPECTED_MESSAGE,
  type ClosingChoices,
  type ClosingErrorView,
  canConfirmClosing,
  chargeCountLabel,
  closedOnError,
  closingErrorView,
  closingRequest,
  FORMER_CLIENT_LABEL,
  generatedChargesHeading,
  isOwed,
  keptChoices,
  NO_POSTERIOR_LABEL,
  PAID_POSTERIOR_HINT,
  POSTERIOR_DEBT_LABEL,
  POSTERIOR_HEADING,
  remainingPosteriorDebt,
  UP_TO_CLOSING_DEBT_LABEL,
  voidCheckboxLabel,
} from './membership-closing-view';
import { BORN_STATUS_LABELS, bornStatus } from './membership-day-view';
import { chargeStatusView, formatDueOn, formatPeriod } from './memberships-view';

type ClosingPanelProps = {
  membership: ContactMembership;
  today: IsoDate;
  onCancel: () => void;
  onClosed: (closing: MembershipClosing) => void;
  onRejected: (message: string | null) => void;
  onSavingChange: (isSaving: boolean) => void;
};

type PanelError = ClosingErrorView & { failedStep: 'preview' | 'save' };

const NO_CHOICES: ClosingChoices = { voidChargeIds: [], reason: '', becomeFormerClient: false };

function DebtLine({ label, debt }: { label: string; debt: ClosingDebt }) {
  return (
    <p className={styles.debt}>
      {label}: <Amount money={debt.total} /> en {chargeCountLabel(debt.chargeCount)}
    </p>
  );
}

export function ClosingPanel({
  membership,
  today,
  onCancel,
  onClosed,
  onRejected,
  onSavingChange,
}: ClosingPanelProps) {
  const [closedOn, setClosedOn] = useState<string>(today);
  const [preview, setPreview] = useState<ClosingPreview | null>(null);
  const [choices, setChoices] = useState(NO_CHOICES);
  const [busyStep, setBusyStep] = useState<PanelError['failedStep'] | null>(null);
  const [error, setError] = useState<PanelError | null>(null);
  const [outdatedMessage, setOutdatedMessage] = useState<string | null>(null);
  const isBusyRef = useRef(false);
  const dateFieldRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const localDateError = closedOnError(closedOn, today);
  const isSaving = busyStep === 'save';
  const { voidChargeIds, reason } = choices;

  useEffect(() => {
    dateFieldRef.current?.focus();
  }, []);

  useEffect(() => {
    if (preview !== null) previewRef.current?.focus();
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

  async function loadPreview() {
    setPreview(null);
    try {
      const result = await window.api.previewClose({ membershipId: membership.id, closedOn });
      if (result.ok) {
        setChoices((current) => keptChoices(current, result.value));
        setPreview(result.value);
        return;
      }
      const view = closingErrorView(result.errors, CLOSING_PREVIEW_UNEXPECTED_MESSAGE);
      setError({ ...view, failedStep: 'preview' });
      onRejected(view.generalMessage);
    } catch {
      setError({
        ...closingErrorView([], CLOSING_PREVIEW_UNEXPECTED_MESSAGE),
        failedStep: 'preview',
      });
    }
  }

  async function save(shown: ClosingPreview) {
    setOutdatedMessage(null);
    onSavingChange(true);
    try {
      const result = await window.api.closeMembership(
        closingRequest(membership.id, shown, choices),
      );
      if (result.ok) {
        onClosed(result.value);
        return;
      }
      const view = closingErrorView(result.errors, CLOSING_UNEXPECTED_MESSAGE);
      onRejected(view.generalMessage);
      if (view.isPreviewOutdated) {
        setOutdatedMessage(view.generalMessage);
        setChoices((current) => ({ ...NO_CHOICES, reason: current.reason }));
        await loadPreview();
        return;
      }
      setError({ ...view, failedStep: 'save' });
    } catch {
      const view = closingErrorView([], CLOSING_UNEXPECTED_MESSAGE);
      setError({ ...view, failedStep: 'save' });
      onRejected(view.generalMessage);
    } finally {
      onSavingChange(false);
    }
  }

  function requestPreview() {
    if (localDateError !== null) return;
    setOutdatedMessage(null);
    void runStep('preview', loadPreview);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    requestPreview();
  }

  function choose(changes: Partial<ClosingChoices>) {
    setChoices((current) => ({ ...current, ...changes }));
    setError(null);
  }

  function toggleVoid(chargeId: number, isMarked: boolean) {
    const others = voidChargeIds.filter((id) => id !== chargeId);
    choose({ voidChargeIds: isMarked ? [...others, chargeId] : others });
  }

  function posteriorItem(charge: ContactCharge) {
    const { tone, icon, label } = chargeStatusView(charge.status);
    return (
      <li key={charge.id}>
        <span>{formatPeriod(charge.period)}</span>
        <span>Fecha límite: {formatDueOn(charge.due_on, today)}</span>
        <Amount money={{ amountCents: charge.amount_cents, currency: charge.currency }} />
        <Tag tone={tone} icon={icon}>
          {label}
        </Tag>
        {isOwed(charge) && (
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={voidChargeIds.includes(charge.id)}
              disabled={isSaving}
              onChange={(event) => toggleVoid(charge.id, event.target.checked)}
            />
            {voidCheckboxLabel(charge.period)}
          </label>
        )}
      </li>
    );
  }

  const shownReasonError = error?.reasonMessage ?? (reason === '' ? null : reasonError(reason));

  return (
    <form
      className={styles.panel}
      aria-label={`${CLOSE_LABEL}: ${membership.plan_name}`}
      onSubmit={submit}
      noValidate
    >
      <TextField
        ref={dateFieldRef}
        label={CLOSED_ON_LABEL}
        type="date"
        value={closedOn}
        max={today}
        error={error?.dateMessage ?? localDateError}
        readOnly={busyStep !== null}
        onChange={(event) => {
          setClosedOn(event.target.value);
          setPreview(null);
          setChoices(NO_CHOICES);
          setError(null);
          setOutdatedMessage(null);
        }}
      />

      {outdatedMessage !== null && <Notice tone="warning" title={outdatedMessage} />}

      {preview !== null && (
        <section
          ref={previewRef}
          className={styles.preview}
          aria-label="Efecto del cierre"
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
        >
          <p>{generatedChargesHeading(preview.generatedCharges.length)}</p>
          {preview.generatedCharges.length > 0 && (
            <ul>
              {preview.generatedCharges.map((charge) => {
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
          {preview.posteriorCharges.length === 0 ? (
            <p>{NO_POSTERIOR_LABEL}</p>
          ) : (
            <>
              <p>{POSTERIOR_HEADING}</p>
              <ul>{preview.posteriorCharges.map(posteriorItem)}</ul>
              {preview.posteriorCharges.some((charge) => charge.status === 'pagado') && (
                <p className={styles.muted}>{PAID_POSTERIOR_HINT}</p>
              )}
            </>
          )}
          <DebtLine label={UP_TO_CLOSING_DEBT_LABEL} debt={preview.debt} />
          <DebtLine
            label={POSTERIOR_DEBT_LABEL}
            debt={remainingPosteriorDebt(preview, voidChargeIds)}
          />
          {voidChargeIds.length > 0 && (
            <div>
              <TextField
                label={REASON_LABEL}
                value={reason}
                hint="Obligatorio. Queda guardado junto a cada cobro anulado."
                error={shownReasonError}
                readOnly={isSaving}
                onChange={(event) => choose({ reason: event.target.value })}
              />
              <p className={styles.muted}>{reasonCounterLabel(reason)}</p>
            </div>
          )}
          {preview.asksFormerClient && (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={choices.becomeFormerClient}
                disabled={isSaving}
                onChange={(event) => choose({ becomeFormerClient: event.target.checked })}
              />
              {FORMER_CLIENT_LABEL}
            </label>
          )}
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
          disabled={localDateError !== null || isSaving}
          isLoading={busyStep === 'preview'}
          loadingLabel="Calculando…"
        >
          Ver efecto
        </Button>
        {preview !== null && (
          <Button
            variant={voidChargeIds.length > 0 ? 'danger' : 'primary'}
            disabled={!canConfirmClosing(voidChargeIds, reason)}
            isLoading={isSaving}
            loadingLabel="Guardando…"
            onClick={() => void runStep('save', () => save(preview))}
          >
            Confirmar
          </Button>
        )}
        <Button onClick={onCancel} disabled={isSaving}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
