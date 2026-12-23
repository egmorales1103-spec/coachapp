import { countOf } from '../format';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import { useClientState, useServices } from './client-context';
import styles from './SpaceNotices.module.css';

export function SpaceNotices() {
  const { store } = useServices();
  const { isSpaceFull, heldRecords, unmatchedRecords } = useClientState();
  const waitingRecords = heldRecords - unmatchedRecords;
  if (!isSpaceFull && heldRecords === 0) return null;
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
          detail="Quedaron de una sesión anterior en este dispositivo y no coinciden con este espacio: son de otra persona o de un programa que ya no está. No se enviaron ni se van a enviar."
        >
          <Button onClick={() => void store.discardHeld()}>Entendido, borrarlos</Button>
        </Message>
      )}
      {waitingRecords > 0 && (
        <Message
          title={`${countOf(waitingRecords, 'registro espera', 'registros esperan')} para enviarse`}
          detail="Quedaron de una sesión anterior. Cuando tu coach publique tu programa sabremos si son de este espacio."
        />
      )}
    </div>
  );
}
