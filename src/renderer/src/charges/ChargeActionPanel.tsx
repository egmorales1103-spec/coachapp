import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { ListedCharge } from '../../../shared/charge-list';
import type { ContactCharge } from '../../../shared/membership';
import type { Result } from '../../../shared/result';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { TextField } from '../components/TextField';
import styles from './ChargesScreen.module.css';
import {
  ACTION_UNEXPECTED_ERROR_VIEW,
  type ActionErrorView,
  actionErrorView,
  actionView,
  CANCEL_LABEL,
  type ChargeActionKind,
  PAID_ON_LABEL,
  paidOnError,
  REASON_LABEL,
  reasonCounterLabel,
  reasonError,
} from './charges-view';

type ChargeActionPanelProps = {
  charge: ListedCharge;
  kind: ChargeActionKind;
  today: string;
  onCancel: () => void;
  onSucceeded: (message: string) => void;
  onFailed: (message: string) => void;
};

function sendAction(
  kind: ChargeActionKind,
  chargeId: number,
  paidOn: string,
  reason: string,
): Promise<Result<ContactCharge>> {
  if (kind === 'pay') return window.api.payCharge({ chargeId, paidOn });
  if (kind === 'voidPayment') return window.api.voidPayment({ chargeId, reason });
  if (kind === 'void') return window.api.voidCharge({ chargeId, reason });
  return window.api.undoChargeVoid({ chargeId, reason });
}

export function ChargeActionPanel({
  charge,
  kind,
  today,
  onCancel,
  onSucceeded,
  onFailed,
}: ChargeActionPanelProps) {
  const view = actionView(kind);
  const [paidOn, setPaidOn] = useState(today);
  const [reason, setReason] = useState('');
  const [isTouched, setIsTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [serverError, setServerError] = useState<ActionErrorView | null>(null);
  const isSendingRef = useRef(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, []);

  const localPaidOnError = kind === 'pay' ? paidOnError(paidOn, today) : null;
  const localReasonError = view.needsReason ? reasonError(reason) : null;
  const canConfirm = localPaidOnError === null && localReasonError === null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setIsTouched(true);
    if (!canConfirm || isSendingRef.current) return;
    isSendingRef.current = true;
    setIsSaving(true);
    setServerError(null);
    try {
      const result = await sendAction(kind, charge.id, paidOn, reason);
      if (result.ok) {
        onSucceeded(view.successMessage);
        return;
      }
      const errorView = actionErrorView(result.errors);
      setServerError(errorView);
      onFailed(result.errors[0]?.message ?? ACTION_UNEXPECTED_ERROR_VIEW.generalMessage ?? '');
    } catch {
      setServerError(ACTION_UNEXPECTED_ERROR_VIEW);
      onFailed(ACTION_UNEXPECTED_ERROR_VIEW.generalMessage ?? '');
    } finally {
      isSendingRef.current = false;
      setIsSaving(false);
    }
  }

  const shownPaidOnError =
    serverError?.paidOnMessage ?? (isTouched || paidOn > today ? localPaidOnError : null);
  const shownReasonError =
    serverError?.reasonMessage ?? (isTouched || reason.length > 0 ? localReasonError : null);

  return (
    <form
      className={styles.panel}
      aria-label={view.confirmLabel}
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      {kind === 'pay' ? (
        <TextField
          ref={firstFieldRef}
          label={PAID_ON_LABEL}
          type="date"
          value={paidOn}
          max={today}
          error={shownPaidOnError}
          onChange={(event) => {
            setPaidOn(event.target.value);
            setServerError(null);
          }}
        />
      ) : (
        <div className={styles.reasonField}>
          <TextField
            ref={firstFieldRef}
            label={REASON_LABEL}
            value={reason}
            hint="Queda guardado junto al cobro."
            error={shownReasonError}
            onChange={(event) => {
              setReason(event.target.value);
              setServerError(null);
            }}
          />
          <p className={styles.counter}>{reasonCounterLabel(reason)}</p>
        </div>
      )}
      {serverError?.generalMessage && <Notice tone="error" title={serverError.generalMessage} />}
      <div className={styles.panelActions}>
        <Button
          type="submit"
          variant={kind === 'pay' ? 'primary' : 'danger'}
          disabled={!canConfirm}
          isLoading={isSaving}
          loadingLabel={view.savingLabel}
        >
          {view.confirmLabel}
        </Button>
        <Button onClick={onCancel} disabled={isSaving}>
          {CANCEL_LABEL}
        </Button>
      </div>
    </form>
  );
}
