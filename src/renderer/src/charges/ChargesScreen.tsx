import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { ChargeFilter, ChargeList, ChargeListRow } from '../../../shared/charge-list';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { ContactDetail } from '../contacts/ContactDetail';
import { chargeStatusView, formatDueOn, formatPeriod } from '../memberships/memberships-view';
import { Amount } from '../money/Amount';
import { ChargeActionPanel } from './ChargeActionPanel';
import styles from './ChargesScreen.module.css';
import {
  actionView,
  CHARGE_FILTER_OPTIONS,
  CHARGE_TABLE_HEADERS,
  CHARGES_LOAD_UNEXPECTED_MESSAGE,
  CHARGES_TITLE,
  type ChargeActionKind,
  chargeActionsFor,
  chargesLoadFailureMessage,
  chargesSummaryLabel,
  DEFAULT_CHARGE_FILTER,
  emptyChargesView,
  isActionAvailable,
  MEMBERSHIP_CLOSED_LABEL,
  openReminderOnce,
  type PageNotice,
  paidOnLabel,
  REMINDER_LABEL,
  REMINDER_OPENING_LABEL,
  reminderButtonFor,
} from './charges-view';

type LoadState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; list: ChargeList };

type OpenAction = { chargeId: number; kind: ChargeActionKind };

type ChargesScreenProps = { onGoToPlans: () => void };

export function ChargesScreen({ onGoToPlans }: ChargesScreenProps) {
  const [filter, setFilter] = useState<ChargeFilter>(DEFAULT_CHARGE_FILTER);
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [openAction, setOpenAction] = useState<OpenAction | null>(null);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [openingIds, setOpeningIds] = useState<ReadonlySet<number>>(new Set());
  const [reminderNotices, setReminderNotices] = useState<ReadonlyMap<number, PageNotice>>(
    new Map(),
  );
  const openingIdsRef = useRef(new Set<number>());
  const filterRef = useRef(filter);
  const requestCountRef = useRef(0);
  const lastFailureRef = useRef<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const revealRow = useCallback((row: HTMLTableRowElement | null) => {
    row?.scrollIntoView({ block: 'nearest' });
  }, []);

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

  useEffect(() => {
    if (openAction === null || load.status !== 'loaded') return;
    const charge = load.list.charges.find(({ id }) => id === openAction.chargeId);
    if (isActionAvailable(charge, openAction.kind)) return;
    setOpenAction(null);
    if (lastFailureRef.current !== null) {
      setNotice({ tone: 'error', text: lastFailureRef.current });
      lastFailureRef.current = null;
    }
  }, [load, openAction]);

  function chooseFilter(next: ChargeFilter) {
    setNotice(null);
    setReminderNotices(new Map());
    setOpenAction(null);
    setFilter(next);
  }

  function openPanel(next: OpenAction) {
    setNotice(null);
    lastFailureRef.current = null;
    setOpenAction(next);
  }

  function actionSucceeded(message: string) {
    setOpenAction(null);
    setReminderNotices(new Map());
    lastFailureRef.current = null;
    setNotice({ tone: 'success', text: message });
    titleRef.current?.focus();
    void loadCharges(true);
  }

  function actionFailed(message: string) {
    lastFailureRef.current = message;
    void loadCharges(true);
  }

  async function remind(chargeId: number) {
    const pending = openReminderOnce(chargeId, openingIdsRef.current, window.api.openReminder);
    setOpeningIds(new Set(openingIdsRef.current));
    const outcome = await pending;
    setOpeningIds(new Set(openingIdsRef.current));
    if (outcome !== null) {
      setReminderNotices((current) => new Map(current).set(chargeId, outcome));
    }
  }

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

  function renderRow(charge: ChargeListRow, list: ChargeList) {
    const status = chargeStatusView(charge.status);
    const isOpen = openAction?.chargeId === charge.id;
    const period = formatPeriod(charge.period);
    const reminder = reminderButtonFor(charge);
    const reminderReasonId = `reminder-reason-${charge.id}`;
    const reminderNotice = reminderNotices.get(charge.id);
    return (
      <Fragment key={charge.id}>
        <tr>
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
          <td>{period}</td>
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
          <td>
            <div className={styles.rowActions}>
              {chargeActionsFor(charge.status).map((kind) => (
                <Button
                  key={kind}
                  variant={kind === 'void' || kind === 'voidPayment' ? 'danger' : 'secondary'}
                  aria-label={`${actionView(kind).rowLabel}: ${charge.contact_name}, ${period}`}
                  aria-expanded={isOpen && openAction?.kind === kind}
                  onClick={() => openPanel({ chargeId: charge.id, kind })}
                >
                  {actionView(kind).rowLabel}
                </Button>
              ))}
              {reminder !== null && (
                <span className={styles.reminder}>
                  <Button
                    aria-label={`${REMINDER_LABEL}: ${charge.contact_name}, ${period}`}
                    aria-describedby={reminder.blockedReason ? reminderReasonId : undefined}
                    disabled={reminder.blockedReason !== null}
                    isLoading={openingIds.has(charge.id)}
                    loadingLabel={REMINDER_OPENING_LABEL}
                    onClick={(event) => {
                      if (event.detail <= 1) void remind(charge.id);
                    }}
                  >
                    {REMINDER_LABEL}
                  </Button>
                </span>
              )}
            </div>
            {reminder?.blockedReason && (
              <p id={reminderReasonId} className={styles.support}>
                {reminder.blockedReason}
              </p>
            )}
          </td>
        </tr>
        {reminderNotice && (
          <tr ref={revealRow}>
            <td colSpan={CHARGE_TABLE_HEADERS.length}>
              <Notice tone={reminderNotice.tone} title={reminderNotice.text} />
            </td>
          </tr>
        )}
        {isOpen && (
          <tr>
            <td colSpan={CHARGE_TABLE_HEADERS.length}>
              <ChargeActionPanel
                charge={charge}
                kind={openAction.kind}
                today={list.today}
                onCancel={() => setOpenAction(null)}
                onSucceeded={actionSucceeded}
                onFailed={actionFailed}
              />
            </td>
          </tr>
        )}
      </Fragment>
    );
  }

  return (
    <section
      className={styles.screen}
      aria-labelledby="charges-title"
      aria-busy={load.status === 'loading'}
    >
      <header>
        <h1 id="charges-title" ref={titleRef} tabIndex={-1}>
          {CHARGES_TITLE}
        </h1>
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
            onClick={() => chooseFilter(value)}
          >
            {label}
          </button>
        ))}
      </fieldset>

      {notice !== null && <Notice tone={notice.tone} title={notice.text} />}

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
