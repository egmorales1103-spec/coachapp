import { countOf } from '../format';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import { useClientState, useServices } from './client-context';
import styles from './SpaceNotices.module.css';

const UNMATCHED_DETAIL =
  'Quedaron de una sesión anterior en este dispositivo y son de otro espacio: el de otra persona o uno que tu coach ya retiró. No se enviaron ni se van a enviar desde este espacio.';
const UNMATCHED_DELETION =
  'Uno es un pedido de borrar datos que el coach no recibió: hay que pedírselo directamente o volver a entrar a ese espacio.';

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
          detail={
            hasUnmatchedDeletion ? `${UNMATCHED_DETAIL} ${UNMATCHED_DELETION}` : UNMATCHED_DETAIL
          }
        >
          <Button onClick={() => void store.discardHeld()}>Entendido, borrarlos</Button>
        </Message>
      )}
    </div>
  );
}
