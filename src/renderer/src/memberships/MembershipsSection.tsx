import { useCallback, useEffect, useState } from 'react';
import type { ContactStage } from '../../../shared/contact';
import type { ContactMembership, ContactMemberships } from '../../../shared/membership';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { Amount } from '../money/Amount';
import styles from './MembershipsSection.module.css';
import {
  CHARGE_TABLE_HEADERS,
  chargeStatusView,
  chargesTableLabel,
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

type MembershipsSectionProps = { contactId: number; stage: ContactStage };

type LoadState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; data: ContactMemberships };

function visibilityLoad(load: LoadState): MembershipsLoad {
  return load.status === 'loaded'
    ? { status: 'loaded', membershipCount: load.data.memberships.length }
    : { status: load.status };
}

function MembershipCard({ membership, today }: { membership: ContactMembership; today: string }) {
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

export function MembershipsSection({ contactId, stage }: MembershipsSectionProps) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });

  const loadMemberships = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const result = await window.api.listMembershipsForContact({ contactId });
      setLoad(
        result.ok
          ? { status: 'loaded', data: result.value }
          : { status: 'failed', message: membershipsLoadFailureMessage(result.errors) },
      );
    } catch {
      setLoad({ status: 'failed', message: MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE });
    }
  }, [contactId]);

  useEffect(() => {
    void loadMemberships();
  }, [loadMemberships]);

  if (!isMembershipsSectionVisible(stage, visibilityLoad(load))) return null;

  return (
    <section
      className={styles.section}
      aria-labelledby="contact-memberships-title"
      aria-busy={load.status === 'loading'}
    >
      <h2 id="contact-memberships-title">{MEMBERSHIPS_SECTION_TITLE}</h2>

      {load.status === 'loading' && <p className={styles.muted}>Cargando…</p>}

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={load.message}
          action={
            <Button icon="refresh-cw" onClick={() => void loadMemberships()}>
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
          <MembershipCard key={membership.id} membership={membership} today={load.data.today} />
        ))}
    </section>
  );
}
