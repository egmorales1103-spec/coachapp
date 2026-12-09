import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChargeFilter, ChargeList, ListedCharge } from '../../../shared/charge-list';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { ContactDetail } from '../contacts/ContactDetail';
import { chargeStatusView, formatDueOn, formatPeriod } from '../memberships/memberships-view';
import { Amount } from '../money/Amount';
import styles from './ChargesScreen.module.css';
import {
  CHARGE_FILTER_OPTIONS,
  CHARGE_TABLE_HEADERS,
  CHARGES_LOAD_UNEXPECTED_MESSAGE,
  CHARGES_TITLE,
  chargesLoadFailureMessage,
  chargesSummaryLabel,
  DEFAULT_CHARGE_FILTER,
  emptyChargesView,
  MEMBERSHIP_CLOSED_LABEL,
  paidOnLabel,
} from './charges-view';

type LoadState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; list: ChargeList };

type ChargesScreenProps = { onGoToPlans: () => void };

export function ChargesScreen({ onGoToPlans }: ChargesScreenProps) {
  const [filter, setFilter] = useState<ChargeFilter>(DEFAULT_CHARGE_FILTER);
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [detailId, setDetailId] = useState<number | null>(null);
  const filterRef = useRef(filter);
  const requestCountRef = useRef(0);

  const loadCharges = useCallback(async (isSilent: boolean) => {
    const requestId = ++requestCountRef.current;
    if (!isSilent) setLoad({ status: 'loading' });
    let next: LoadState;
    try {
      const result = await window.api.listCharges({ filter: filterRef.current });
      next = result.ok
        ? { status: 'loaded', list: result.value }
        : { status: 'failed', message: chargesLoadFailureMessage(result.errors) };
    } catch {
      next = { status: 'failed', message: CHARGES_LOAD_UNEXPECTED_MESSAGE };
    }
    if (requestId === requestCountRef.current) setLoad(next);
  }, []);

  useEffect(() => {
    filterRef.current = filter;
    void loadCharges(false);
  }, [filter, loadCharges]);

  useEffect(() => {
    return window.api.onGenerationReport(() => void loadCharges(true));
  }, [loadCharges]);

  if (detailId !== null) {
    return (
      <ContactDetail
        key={detailId}
        id={detailId}
        onBack={() => {
          setDetailId(null);
          void loadCharges(true);
        }}
        backLabel="Volver a cobros"
        onGoToPlans={onGoToPlans}
      />
    );
  }

  const summary =
    load.status === 'loaded'
      ? chargesSummaryLabel(load.list.count, load.list.totalCents, load.list.currency)
      : load.status === 'failed'
        ? 'Sin datos'
        : 'Cargando…';

  function renderRow(charge: ListedCharge, list: ChargeList) {
    const status = chargeStatusView(charge.status);
    return (
      <tr key={charge.id}>
        <td>
          <button
            type="button"
            className={styles.contactLink}
            onClick={() => setDetailId(charge.contact_id)}
          >
            {charge.contact_name}
          </button>
          {charge.membership_closed_on !== null && (
            <p className={styles.closedMark}>
              <Tag icon="circle-slash">{MEMBERSHIP_CLOSED_LABEL}</Tag>
            </p>
          )}
        </td>
        <td>{charge.plan_name}</td>
        <td>{formatPeriod(charge.period)}</td>
        <td className={styles.date}>{formatDueOn(charge.due_on, list.today)}</td>
        <td className={styles.amount}>
          <Amount money={{ amountCents: charge.amount_cents, currency: charge.currency }} />
        </td>
        <td>
          <Tag tone={status.tone} icon={status.icon}>
            {status.label}
          </Tag>
          {charge.status === 'pagado' && charge.paid_on !== null && (
            <p className={styles.support}>{paidOnLabel(charge.paid_on)}</p>
          )}
        </td>
      </tr>
    );
  }

  return (
    <section
      className={styles.screen}
      aria-labelledby="charges-title"
      aria-busy={load.status === 'loading'}
    >
      <header>
        <h1 id="charges-title">{CHARGES_TITLE}</h1>
        <p className={styles.summary}>{summary}</p>
      </header>

      <fieldset className={styles.filters}>
        <legend className={styles.visuallyHidden}>Filtrar cobros por estado</legend>
        {CHARGE_FILTER_OPTIONS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className={styles.filter}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </fieldset>

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={load.message}
          action={
            <Button icon="refresh-cw" onClick={() => void loadCharges(false)}>
              Reintentar
            </Button>
          }
        />
      )}

      {load.status === 'loaded' && load.list.charges.length === 0 && (
        <EmptyState icon="wallet" {...emptyChargesView(filter)} />
      )}

      {load.status === 'loaded' && load.list.charges.length > 0 && (
        <Table label="Cobros" headers={CHARGE_TABLE_HEADERS}>
          {load.list.charges.map((charge) => renderRow(charge, load.list))}
        </Table>
      )}
    </section>
  );
}
