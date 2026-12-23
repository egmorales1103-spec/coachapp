import { useState } from 'react';
import { Tag } from '../../renderer/src/components/Tag';
import { Amount } from '../../renderer/src/money/Amount';
import type { ClientSnapshot, PublishedMembership } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import { formatDayWithArticle, formatMonth } from '../format';
import { Button } from '../ui/Button';
import { Row } from '../ui/Row';
import { Card, List, Section } from '../ui/Surface';
import { chargesNewestFirst, isActive, membershipsByActivity, statusOf } from './account-view';
import { ChargeTag } from './ChargeTag';
import styles from './MembershipSection.module.css';

const COLLAPSED_CHARGES = 4;

interface BillingProps {
  snapshot: ClientSnapshot;
  today: IsoDate;
}

function Membership({ membership, today }: { membership: PublishedMembership; today: IsoDate }) {
  const isOpen = isActive(membership, today);
  return (
    <Card>
      <div className={styles.membership}>
        <div className={styles.plan}>
          <h3>{membership.planName}</h3>
          <Tag tone={isOpen ? 'emphasis' : 'neutral'}>{isOpen ? 'Activa' : 'Cerrada'}</Tag>
        </div>
        <p className={styles.price}>
          <Amount money={{ amountCents: membership.priceCents, currency: membership.currency }} />
          <span> al mes</span>
        </p>
        <p className={styles.terms}>
          Desde {formatDayWithArticle(membership.startOn, today)}
          {membership.closedOn
            ? ` hasta ${formatDayWithArticle(membership.closedOn, today)}`
            : `. Se paga el día ${membership.dayOfMonth} de cada mes`}
          .
        </p>
      </div>
    </Card>
  );
}

export function MembershipSection({ snapshot, today }: BillingProps) {
  const memberships = membershipsByActivity(snapshot.memberships, today);
  return (
    <Section title="Membresía">
      {memberships.length === 0 ? (
        <Card>
          <p className={styles.terms}>
            No hay membresía ni cobros para mostrar aquí. Si tenés dudas, preguntale a tu coach.
          </p>
        </Card>
      ) : (
        memberships.map((membership) => (
          <Membership key={membership.id} membership={membership} today={today} />
        ))
      )}
    </Section>
  );
}

export function ChargesSection({ snapshot, today }: BillingProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const charges = chargesNewestFirst(snapshot.charges);
  if (charges.length === 0) return null;
  const shown = isExpanded ? charges : charges.slice(0, COLLAPSED_CHARGES);
  return (
    <Section title="Cobros">
      <List>
        {shown.map((charge) => {
          const status = statusOf(charge, today);
          return (
            <Row
              key={charge.id}
              title={formatMonth(charge.dueOn)}
              detail={
                charge.paidOn
                  ? `Pagado ${formatDayWithArticle(charge.paidOn, today)}`
                  : `${status === 'vencido' ? 'Venció' : 'Vence'} ${formatDayWithArticle(charge.dueOn, today)}`
              }
              value={
                <>
                  <Amount money={charge} />
                  {status !== 'anulado' && <ChargeTag status={status} />}
                </>
              }
            />
          );
        })}
      </List>
      {charges.length > COLLAPSED_CHARGES && (
        <Button
          variant="quiet"
          isBlock
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded(!isExpanded)}
        >
          {isExpanded ? 'Ver menos' : `Ver los ${charges.length} cobros`}
        </Button>
      )}
    </Section>
  );
}
