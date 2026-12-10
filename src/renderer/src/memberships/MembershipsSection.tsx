import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact, ContactStage } from '../../../shared/contact';
import type { ContactMembership, ContactMemberships, DayChange } from '../../../shared/membership';
import type { IsoDate } from '../../../shared/rules/date';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { Amount } from '../money/Amount';
import { DayChangePanel } from './DayChangePanel';
import { FormerClientAction } from './FormerClientAction';
import styles from './MembershipsSection.module.css';
import {
  canBecomeFormerClient,
  chargeCountLabel,
  closedOnText,
  DEBT_LABEL,
  owedDebt,
  UP_TO_DATE_LABEL,
} from './membership-closing-view';
import {
  CHANGE_DAY_LABEL,
  canChangeDay,
  changeDayButtonName,
  dayChangedMessage,
  isChangeDayBlocked,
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
  MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE,
  MEMBERSHIPS_SECTION_TITLE,
  type MembershipsLoad,
  membershipPrice,
  membershipsLoadFailureMessage,
  NO_CHARGES_YET_LABEL,
  NO_MEMBERSHIPS_LABEL,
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
  openDayId: number | null;
  savingDayId: number | null;
  onOpenDayChange: (membershipId: number | null) => void;
  onSavingDayChange: (membershipId: number | null) => void;
};

function MembershipCard({
  membership,
  today,
  onOutdated,
  openDayId,
  savingDayId,
  onOpenDayChange,
  onSavingDayChange,
}: MembershipCardProps) {
  const isChangingDay = openDayId === membership.id;
  const [savedChange, setSavedChange] = useState<DayChange | null>(null);
  const changeDayButtonRef = useRef<HTMLButtonElement>(null);
  const savedMessage = savedChange === null ? null : dayChangedMessage(savedChange);
  const debt = owedDebt(membership.charges, membership.currency);

  function closeDayChange() {
    onOpenDayChange(null);
    changeDayButtonRef.current?.focus();
  }

  function showSaved(change: DayChange) {
    setSavedChange(change);
    closeDayChange();
    onOutdated();
  }

  return (
    <article className={styles.membership}>
      <h3>{membership.plan_name}</h3>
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
      {canChangeDay(membership) && (
        <div className={styles.actions}>
          <Button
            ref={changeDayButtonRef}
            aria-label={changeDayButtonName(membership.plan_name)}
            aria-expanded={isChangingDay}
            disabled={isChangeDayBlocked(savingDayId, membership.id)}
            onClick={() => {
              setSavedChange(null);
              onOpenDayChange(membership.id);
            }}
          >
            {CHANGE_DAY_LABEL}
          </Button>
        </div>
      )}
      {isChangingDay && (
        <DayChangePanel
          membership={membership}
          today={today}
          onCancel={closeDayChange}
          onSaved={showSaved}
          onRejected={onOutdated}
          onSavingChange={(isSaving) => onSavingDayChange(isSaving ? membership.id : null)}
        />
      )}
      {savedMessage !== null && (
        <Notice tone="success" title={savedMessage.title} detail={savedMessage.detail} />
      )}
      {savedChange !== null && savedChange.warning !== null && (
        <Notice tone="warning" title={savedChange.warning} />
      )}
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
  const [openDayId, setOpenDayId] = useState<number | null>(null);
  const [savingDayId, setSavingDayId] = useState<number | null>(null);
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
            openDayId={openDayId}
            savingDayId={savingDayId}
            onOpenDayChange={setOpenDayId}
            onSavingDayChange={setSavingDayId}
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
