import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact, ContactStage } from '../../../shared/contact';
import type {
  ContactMembership,
  ContactMemberships,
  DayChange,
  MembershipClosing,
} from '../../../shared/membership';
import type { IsoDate } from '../../../shared/rules/date';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { Amount } from '../money/Amount';
import { ClosingPanel } from './ClosingPanel';
import { DayChangePanel } from './DayChangePanel';
import { FormerClientAction } from './FormerClientAction';
import styles from './MembershipsSection.module.css';
import {
  CLOSE_LABEL,
  canBecomeFormerClient,
  chargeCountLabel,
  closeButtonName,
  closedMessage,
  closedOnText,
  DEBT_LABEL,
  isActiveMembership,
  owedDebt,
  UP_TO_DATE_LABEL,
} from './membership-closing-view';
import {
  CHANGE_DAY_LABEL,
  changeDayButtonName,
  dayChangedMessage,
  REFRESH_FAILED_TITLE,
} from './membership-day-view';
import {
  CHARGE_TABLE_HEADERS,
  chargeStatusView,
  chargesTableLabel,
  focusTargetAfterRetry,
  formatDayOfMonth,
  formatDueOn,
  formatPeriod,
  formatStartOn,
  isMembershipsSectionVisible,
  isPanelButtonBlocked,
  MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE,
  MEMBERSHIPS_SECTION_TITLE,
  type MembershipsLoad,
  membershipPrice,
  membershipsLoadFailureMessage,
  NO_CHARGES_YET_LABEL,
  NO_MEMBERSHIPS_LABEL,
  type OpenPanel,
} from './memberships-view';

type MembershipsSectionProps = {
  contactId: number;
  stage: ContactStage;
  onStageChanged: (contact: Contact) => void;
  onHiddenAfterRetry: () => void;
};

type LoadState =
  | { status: 'loading'; isRetry: boolean }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; data: ContactMemberships };

function visibilityLoad(load: LoadState): MembershipsLoad {
  return load.status === 'loaded'
    ? { status: 'loaded', membershipCount: load.data.memberships.length }
    : load.status === 'loading'
      ? { status: 'loading', isRetry: load.isRetry }
      : { status: 'failed' };
}

type MembershipCardProps = {
  membership: ContactMembership;
  today: IsoDate;
  onOutdated: () => void;
  openPanel: OpenPanel | null;
  savingPanel: OpenPanel | null;
  onOpenPanel: (panel: OpenPanel | null) => void;
  onSavingPanel: (panel: OpenPanel | null) => void;
  onStageChanged: (contact: Contact) => void;
};

type SavedResult = { title: string; detail: string | null; warning: string | null };

function MembershipCard({
  membership,
  today,
  onOutdated,
  openPanel,
  savingPanel,
  onOpenPanel,
  onSavingPanel,
  onStageChanged,
}: MembershipCardProps) {
  const isActive = isActiveMembership(membership);
  const openKind = isActive && openPanel?.membershipId === membership.id ? openPanel.kind : null;
  const [saved, setSaved] = useState<SavedResult | null>(null);
  const [rejection, setRejection] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const changeDayButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const debt = owedDebt(membership.charges, membership.currency);

  function open(kind: OpenPanel['kind']) {
    setSaved(null);
    setRejection(null);
    onOpenPanel({ membershipId: membership.id, kind });
  }

  function dismissPanel() {
    setRejection(null);
    onOpenPanel(null);
  }

  function cancelPanel(button: HTMLButtonElement | null) {
    dismissPanel();
    button?.focus();
  }

  function showDaySaved(change: DayChange) {
    setSaved({ ...dayChangedMessage(change), warning: change.warning });
    cancelPanel(changeDayButtonRef.current);
    onOutdated();
  }

  function showClosed(closing: MembershipClosing) {
    setSaved({ ...closedMessage(closing), warning: null });
    dismissPanel();
    titleRef.current?.focus();
    onStageChanged(closing.contact);
    onOutdated();
  }

  function showRejected(message: string | null) {
    setRejection(message);
    onOutdated();
  }

  function panelProps(kind: OpenPanel['kind']) {
    return {
      membership,
      today,
      onRejected: showRejected,
      onSavingChange: (isSaving: boolean) =>
        onSavingPanel(isSaving ? { membershipId: membership.id, kind } : null),
    };
  }

  function panelButtonProps(kind: OpenPanel['kind']) {
    return {
      'aria-expanded': openKind === kind,
      disabled: isPanelButtonBlocked(savingPanel, membership.id, kind),
      onClick: () => open(kind),
    };
  }

  return (
    <article className={styles.membership}>
      <h3 ref={titleRef} tabIndex={-1}>
        {membership.plan_name}
      </h3>
      <p className={styles.terms}>
        <span>
          <Amount money={membershipPrice(membership)} /> al mes
        </span>
        <span>{formatStartOn(membership.start_on)}</span>
        <span>{formatDayOfMonth(membership.day_of_month)}</span>
      </p>
      <div className={styles.standing}>
        {membership.closed_on !== null && (
          <Tag tone="neutral" icon="circle-slash">
            {closedOnText(membership.closed_on)}
          </Tag>
        )}
        {debt.chargeCount === 0 ? (
          <Tag tone="success" icon="circle-check">
            {UP_TO_DATE_LABEL}
          </Tag>
        ) : (
          <span>
            {DEBT_LABEL}: <Amount money={debt.total} /> en {chargeCountLabel(debt.chargeCount)}
          </span>
        )}
      </div>
      {isActive && (
        <div className={styles.actions}>
          <Button
            ref={changeDayButtonRef}
            aria-label={changeDayButtonName(membership.plan_name)}
            {...panelButtonProps('day')}
          >
            {CHANGE_DAY_LABEL}
          </Button>
          <Button
            ref={closeButtonRef}
            aria-label={closeButtonName(membership.plan_name)}
            {...panelButtonProps('close')}
          >
            {CLOSE_LABEL}
          </Button>
        </div>
      )}
      {openKind === 'day' && (
        <DayChangePanel
          {...panelProps('day')}
          onCancel={() => cancelPanel(changeDayButtonRef.current)}
          onSaved={showDaySaved}
        />
      )}
      {openKind === 'close' && (
        <ClosingPanel
          {...panelProps('close')}
          onCancel={() => cancelPanel(closeButtonRef.current)}
          onClosed={showClosed}
        />
      )}
      {!isActive && rejection !== null && <Notice tone="error" title={rejection} />}
      {saved !== null && <Notice tone="success" title={saved.title} detail={saved.detail} />}
      {saved !== null && saved.warning !== null && <Notice tone="warning" title={saved.warning} />}
      {membership.charges.length === 0 ? (
        <p className={styles.muted}>{NO_CHARGES_YET_LABEL}</p>
      ) : (
        <div className={styles.charges}>
          <Table label={chargesTableLabel(membership.plan_name)} headers={CHARGE_TABLE_HEADERS}>
            {membership.charges.map((row) => {
              const status = chargeStatusView(row.status);
              return (
                <tr key={row.id}>
                  <td>{formatPeriod(row.period)}</td>
                  <td className={styles.date}>{formatDueOn(row.due_on, today)}</td>
                  <td>
                    <Amount money={{ amountCents: row.amount_cents, currency: row.currency }} />
                  </td>
                  <td>
                    <Tag tone={status.tone} icon={status.icon}>
                      {status.label}
                    </Tag>
                  </td>
                </tr>
              );
            })}
          </Table>
        </div>
      )}
    </article>
  );
}

export function MembershipsSection({
  contactId,
  stage,
  onStageChanged,
  onHiddenAfterRetry,
}: MembershipsSectionProps) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading', isRetry: false });
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [openPanel, setOpenPanel] = useState<OpenPanel | null>(null);
  const [savingPanel, setSavingPanel] = useState<OpenPanel | null>(null);
  const requestCountRef = useRef(0);
  const isFocusPendingAfterRetryRef = useRef(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);

  const fetchMemberships = useCallback(async (): Promise<LoadState | null> => {
    const requestId = ++requestCountRef.current;
    let next: LoadState;
    try {
      const result = await window.api.listMembershipsForContact({ contactId });
      next = result.ok
        ? { status: 'loaded', data: result.value }
        : { status: 'failed', message: membershipsLoadFailureMessage(result.errors) };
    } catch {
      next = { status: 'failed', message: MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE };
    }
    return requestId === requestCountRef.current ? next : null;
  }, [contactId]);

  const loadMemberships = useCallback(
    async (isRetry: boolean) => {
      setLoad({ status: 'loading', isRetry });
      setRefreshError(null);
      const next = await fetchMemberships();
      if (next !== null) setLoad(next);
    },
    [fetchMemberships],
  );

  const refreshMemberships = useCallback(async () => {
    const next = await fetchMemberships();
    if (next === null) return;
    if (next.status === 'failed') {
      setRefreshError(next.message);
      return;
    }
    setRefreshError(null);
    setLoad(next);
  }, [fetchMemberships]);

  useEffect(() => {
    void loadMemberships(false);
  }, [loadMemberships]);

  useEffect(() => {
    if (!isFocusPendingAfterRetryRef.current) return;
    const target = focusTargetAfterRetry(stage, visibilityLoad(load));
    if (target === null) return;
    isFocusPendingAfterRetryRef.current = false;
    if (target === 'retry-button') retryButtonRef.current?.focus();
    else if (target === 'section-title') titleRef.current?.focus();
    else onHiddenAfterRetry();
  }, [load, stage, onHiddenAfterRetry]);

  function retry() {
    isFocusPendingAfterRetryRef.current = true;
    titleRef.current?.focus();
    void loadMemberships(true);
  }

  if (!isMembershipsSectionVisible(stage, visibilityLoad(load))) return null;

  return (
    <section
      className={styles.section}
      aria-labelledby="contact-memberships-title"
      aria-busy={load.status === 'loading'}
    >
      <h2 id="contact-memberships-title" ref={titleRef} tabIndex={-1}>
        {MEMBERSHIPS_SECTION_TITLE}
      </h2>

      {load.status === 'loading' && <p className={styles.muted}>Cargando…</p>}

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={load.message}
          action={
            <Button ref={retryButtonRef} icon="refresh-cw" onClick={retry}>
              Reintentar
            </Button>
          }
        />
      )}

      {refreshError !== null && (
        <Notice
          tone="error"
          title={REFRESH_FAILED_TITLE}
          detail={refreshError}
          action={
            <Button icon="refresh-cw" onClick={() => void refreshMemberships()}>
              Reintentar
            </Button>
          }
        />
      )}

      {load.status === 'loaded' && load.data.memberships.length === 0 && (
        <p className={styles.muted}>{NO_MEMBERSHIPS_LABEL}</p>
      )}

      {load.status === 'loaded' &&
        load.data.memberships.map((membership) => (
          <MembershipCard
            key={membership.id}
            membership={membership}
            today={load.data.today}
            onOutdated={() => void refreshMemberships()}
            openPanel={openPanel}
            savingPanel={savingPanel}
            onOpenPanel={setOpenPanel}
            onSavingPanel={setSavingPanel}
            onStageChanged={onStageChanged}
          />
        ))}

      {load.status === 'loaded' && (
        <FormerClientAction
          contactId={contactId}
          isAvailable={canBecomeFormerClient(stage, load.data.memberships)}
          onMoved={(contact) => {
            onStageChanged(contact);
            void refreshMemberships();
          }}
          onRejected={() => void refreshMemberships()}
        />
      )}
    </section>
  );
}
