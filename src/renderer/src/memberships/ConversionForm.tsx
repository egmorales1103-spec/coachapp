import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import type { Plan } from '../../../shared/plan';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { SelectField } from '../components/SelectField';
import { Table } from '../components/Table';
import { TextField } from '../components/TextField';
import { Amount } from '../money/Amount';
import styles from './ConversionForm.module.css';
import {
  activePlans,
  CHARGE_COUNT_CHANGED_MESSAGE,
  CONVERSION_FORM_TITLE,
  CONVERSION_LOAD_UNEXPECTED_MESSAGE,
  CONVERSION_UNEXPECTED_MESSAGE,
  CONVERTING_LABEL,
  type ConversionFormValues,
  checkConversionInput,
  conversionFailure,
  conversionLoadFailureMessage,
  conversionRequest,
  createPreviewRequests,
  GO_TO_PLANS_LABEL,
  initialConversionValues,
  manyChargesWarning,
  NO_ACTIVE_PLANS_LABEL,
  PLAN_FIELD_LABEL,
  PREVIEW_CHARGE_HEADERS,
  PREVIEW_UNEXPECTED_MESSAGE,
  type PreviewState,
  planOptions,
  previewChargeRows,
  previewTitle,
  START_ON_FIELD_LABEL,
  submitBlockedReason,
  submitLabel,
} from './conversion-view';

type ConversionFormProps = {
  contactId: number;
  onConverted: (contact: Contact) => void;
  onContactStale: (message: string) => void;
  onCancel: () => void;
  onGoToPlans: () => void;
};

type LoadState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; plans: Plan[] };

export function ConversionForm({
  contactId,
  onConverted,
  onContactStale,
  onCancel,
  onGoToPlans,
}: ConversionFormProps) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [values, setValues] = useState<ConversionFormValues>(initialConversionValues(''));
  const [preview, setPreview] = useState<PreviewState>({ status: 'loading' });
  const [countChanged, setCountChanged] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const previewRequestsRef = useRef(createPreviewRequests());
  const planSelectRef = useRef<HTMLSelectElement>(null);
  const firstActionRef = useRef<HTMLButtonElement>(null);
  const onContactStaleRef = useRef(onContactStale);

  useEffect(() => {
    onContactStaleRef.current = onContactStale;
  }, [onContactStale]);

  const loadOptions = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const [plans, memberships] = await Promise.all([
        window.api.listPlans(),
        window.api.listMembershipsForContact({ contactId }),
      ]);
      if (!plans.ok) {
        setLoad({ status: 'failed', message: conversionLoadFailureMessage(plans.errors) });
        return;
      }
      if (!memberships.ok) {
        setLoad({ status: 'failed', message: conversionLoadFailureMessage(memberships.errors) });
        return;
      }
      setValues(initialConversionValues(memberships.value.today));
      setLoad({ status: 'loaded', plans: activePlans(plans.value) });
    } catch {
      setLoad({ status: 'failed', message: CONVERSION_LOAD_UNEXPECTED_MESSAGE });
    }
  }, [contactId]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  const hasPlans = load.status === 'loaded' && load.plans.length > 0;

  useEffect(() => {
    if (load.status === 'loading') return;
    if (hasPlans) planSelectRef.current?.focus();
    else firstActionRef.current?.focus();
  }, [load.status, hasPlans]);

  const requestPreview = useCallback(
    (formValues: ConversionFormValues) => {
      const check = checkConversionInput(formValues);
      const requestId = previewRequestsRef.current.start();
      if (check.status === 'missing') {
        setPreview({ status: 'missing', reason: check.reason });
        return;
      }
      setPreview({ status: 'loading' });
      const isLatest = () => previewRequestsRef.current.isLatest(requestId);
      window.api
        .previewConversion({ contactId, ...check.input })
        .then((result) => {
          if (!isLatest()) return;
          if (result.ok) {
            setPreview({ status: 'ready', input: check.input, preview: result.value });
            return;
          }
          const failure = conversionFailure(result.errors, PREVIEW_UNEXPECTED_MESSAGE);
          if (failure.kind === 'contact-stale') onContactStaleRef.current(failure.message);
          else setPreview({ status: 'failed', message: failure.message });
        })
        .catch(() => {
          if (isLatest()) setPreview({ status: 'failed', message: PREVIEW_UNEXPECTED_MESSAGE });
        });
    },
    [contactId],
  );

  useEffect(() => {
    if (hasPlans) requestPreview(values);
  }, [hasPlans, values, requestPreview]);

  function updateField(field: keyof ConversionFormValues, value: string) {
    setCountChanged(false);
    setSaveError(null);
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function convert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request = conversionRequest(contactId, preview);
    if (request === null || isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    setCountChanged(false);
    try {
      const result = await window.api.convertToClient(request);
      if (result.ok) {
        onConverted(result.value.contact);
        return;
      }
      const failure = conversionFailure(result.errors, CONVERSION_UNEXPECTED_MESSAGE);
      if (failure.kind === 'charge-count-changed') {
        setCountChanged(true);
        requestPreview(values);
      } else if (failure.kind === 'contact-stale') {
        onContactStale(failure.message);
      } else {
        setSaveError(failure.message);
      }
    } catch {
      setSaveError(CONVERSION_UNEXPECTED_MESSAGE);
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }

  if (load.status === 'loading') {
    return (
      <div className={styles.form} aria-busy="true">
        <p className={styles.muted}>Cargando…</p>
      </div>
    );
  }

  if (load.status === 'failed') {
    return (
      <Notice
        tone="error"
        title={load.message}
        action={
          <div className={styles.actions}>
            <Button ref={firstActionRef} icon="refresh-cw" onClick={() => void loadOptions()}>
              Reintentar
            </Button>
            <Button onClick={onCancel}>Cancelar</Button>
          </div>
        }
      />
    );
  }

  if (!hasPlans) {
    return (
      <Notice
        tone="warning"
        title={NO_ACTIVE_PLANS_LABEL}
        action={
          <div className={styles.actions}>
            <Button ref={firstActionRef} onClick={onGoToPlans}>
              {GO_TO_PLANS_LABEL}
            </Button>
            <Button onClick={onCancel}>Cancelar</Button>
          </div>
        }
      />
    );
  }

  const blockedReason = submitBlockedReason(preview);
  const readyPreview = preview.status === 'ready' ? preview : null;
  const warning = readyPreview ? manyChargesWarning(readyPreview.preview) : null;
  const rows = readyPreview ? previewChargeRows(readyPreview.preview) : [];

  return (
    <form className={styles.form} onSubmit={convert} noValidate>
      <h3>{CONVERSION_FORM_TITLE}</h3>
      <div className={styles.fields}>
        <SelectField
          ref={planSelectRef}
          label={PLAN_FIELD_LABEL}
          options={planOptions(load.plans)}
          value={values.planId}
          disabled={isSaving}
          onChange={(event) => updateField('planId', event.target.value)}
        />
        <TextField
          type="date"
          label={START_ON_FIELD_LABEL}
          value={values.startOn}
          disabled={isSaving}
          onChange={(event) => updateField('startOn', event.target.value)}
        />
      </div>

      {countChanged && <Notice tone="warning" title={CHARGE_COUNT_CHANGED_MESSAGE} />}
      {preview.status === 'failed' && <Notice tone="error" title={preview.message} />}
      {saveError && <Notice tone="error" title={saveError} />}

      {readyPreview && (
        <div className={styles.preview} aria-live="polite">
          <p>{previewTitle(rows.length, readyPreview.input.startOn)}</p>
          {warning && <p className={styles.warning}>{warning}</p>}
          {rows.length > 0 && (
            <Table label="Cobros que se crearán" headers={PREVIEW_CHARGE_HEADERS}>
              {rows.map((row) => (
                <tr key={row.period}>
                  <td>{row.month}</td>
                  <td>{row.dueOn}</td>
                  <td>
                    <Amount money={row.amount} />
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}

      {blockedReason && <p className={styles.muted}>{blockedReason}</p>}

      <div className={styles.actions}>
        <Button
          type="submit"
          variant="primary"
          isLoading={isSaving}
          loadingLabel={CONVERTING_LABEL}
          disabled={readyPreview === null}
        >
          {submitLabel(rows.length)}
        </Button>
        <Button disabled={isSaving} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
