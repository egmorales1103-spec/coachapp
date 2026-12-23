import { countOf } from '../format';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import { useClientState, useServices } from './client-context';
import styles from './SpaceNotices.module.css';
import { unmatchedRecordsDetail } from './unmatched-records-view';

export function SpaceNotices() {
  const { store } = useServices();
  const { isSpaceFull, unmatchedRecords, hasUnmatchedDeletion } = useClientState();
  if (!isSpaceFull && unmatchedRecords === 0) return null;
  return (
    <div className={styles.notices}>
      {isSpaceFull && (
        <Message
          tone="warning"
          title="Tu espacio está lleno. Avisale a tu coach"
          detail="Lo nuevo sigue en este dispositivo y se envía cuando haya lugar."
        />
      )}
      {unmatchedRecords > 0 && (
        <Message
          tone="warning"
          title={`${countOf(unmatchedRecords, 'registro no se puede', 'registros no se pueden')} enviar`}
          detail={unmatchedRecordsDetail(hasUnmatchedDeletion)}
        >
          <Button onClick={() => void store.discardHeld()}>Entendido, borrarlos</Button>
        </Message>
      )}
    </div>
  );
}
