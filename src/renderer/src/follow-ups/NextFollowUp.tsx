import type { PendingFollowUp } from '../../../shared/follow-up';
import { OVERDUE_LABEL } from '../contacts/follow-up-view';
import styles from './NextFollowUp.module.css';
import { FOLLOW_UP_NOT_LOADED_LABEL, nextFollowUpLabel } from './next-follow-up-view';
import type { FollowUpsLoad } from './use-contacts-with-follow-ups';

type NextFollowUpProps = {
  load: FollowUpsLoad;
  followUp: PendingFollowUp | null;
};

export function NextFollowUp({ load, followUp }: NextFollowUpProps) {
  if (load.status === 'loading') return <>Cargando…</>;
  if (load.status === 'failed') return <>{FOLLOW_UP_NOT_LOADED_LABEL}</>;
  return (
    <>
      {nextFollowUpLabel(followUp, load.pending.today)}
      {followUp?.overdue && <span className={styles.overdue}> {OVERDUE_LABEL}</span>}
    </>
  );
}
