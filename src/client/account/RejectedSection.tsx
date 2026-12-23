import { useClientState, useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import { Section } from '../ui/Surface';
import { describeRecord } from './account-view';

export function RejectedSection() {
  const { store } = useServices();
  const { queue } = useClientState();
  const rejected = queue.filter(({ status }) => status === 'rejected');
  if (rejected.length === 0) return null;
  return (
    <Section title="No se pudieron enviar">
      {rejected.map(({ id, event, reason }) => (
        <Message key={id} tone="warning" title={describeRecord(event)} detail={reason}>
          <Button onClick={() => void store.retryRecord(id)}>Reintentar</Button>
          <Button variant="quiet" onClick={() => void store.discardRecord(id)}>
            Borrar
          </Button>
        </Message>
      ))}
    </Section>
  );
}
