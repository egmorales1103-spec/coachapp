import { useClientState, useSnapshot, useToday } from '../shell/client-context';
import { ScreenHeader } from '../shell/ScreenHeader';
import styles from './AccountScreen.module.css';
import { DataSection } from './DataSection';
import { HistorySection } from './HistorySection';
import { ChargesSection, MembershipSection } from './MembershipSection';
import { PlansSection } from './PlansSection';
import { RejectedSection } from './RejectedSection';

export function AccountScreen() {
  const snapshot = useSnapshot();
  const { events } = useClientState();
  const today = useToday();
  return (
    <>
      <ScreenHeader
        title={snapshot?.clientName ?? 'Cuenta'}
        subtitle={snapshot ? `Tu coach es ${snapshot.coachName}` : null}
      />
      <div className={styles.layout}>
        <div className={styles.column}>
          <RejectedSection />
          {snapshot && <MembershipSection snapshot={snapshot} today={today} />}
          {snapshot && <ChargesSection snapshot={snapshot} today={today} />}
          {snapshot && <PlansSection snapshot={snapshot} today={today} />}
        </div>
        <div className={styles.column}>
          <HistorySection events={events} today={today} />
          <DataSection />
        </div>
      </div>
    </>
  );
}
