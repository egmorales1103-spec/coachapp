import { Amount } from '../../renderer/src/money/Amount';
import type { ClientSnapshot } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import { ChargeTag } from '../account/ChargeTag';
import { countOf, formatDayWithArticle } from '../format';
import { LinkRow } from '../ui/Row';
import { List, Section } from '../ui/Surface';
import { pendingCharges } from './today-view';

const MAX_LISTED = 2;

export function PendingSection({ snapshot, today }: { snapshot: ClientSnapshot; today: IsoDate }) {
  const pending = pendingCharges(snapshot.charges, today);
  if (pending.length === 0) return null;
  const hidden = pending.length - MAX_LISTED;
  const planOf = (membershipId: number) =>
    snapshot.memberships.find(({ id }) => id === membershipId)?.planName ?? 'Membresía';
  return (
    <Section title="Pendientes">
      <List>
        {pending.slice(0, MAX_LISTED).map(({ charge, urgency }) => (
          <LinkRow
            key={charge.id}
            href="#/cuenta"
            title={<Amount money={charge} />}
            detail={`${planOf(charge.membershipId)} · ${urgency === 'vencido' ? 'venció' : 'vence'} ${formatDayWithArticle(charge.dueOn, today)}`}
            value={<ChargeTag status={urgency} />}
          />
        ))}
        {hidden > 0 && (
          <LinkRow href="#/cuenta" title={`Ver ${countOf(hidden, 'cobro más', 'cobros más')}`} />
        )}
      </List>
    </Section>
  );
}
