import { useState } from 'react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useServices } from './client-context';

export function NothingPublished({ coachWaits = false }: { coachWaits?: boolean }) {
  const { store } = useServices();
  const [isChecking, setIsChecking] = useState(false);
  const check = async () => {
    setIsChecking(true);
    await store.resumeSync();
    setIsChecking(false);
  };
  return (
    <EmptyState
      icon="calendar-check"
      title="Todavía no hay nada publicado"
      detail={
        coachWaits
          ? 'Tu coach está preparando tu plan. Cuando lo publique, lo ves aquí.'
          : 'Cuando tu coach lo publique, lo ves aquí.'
      }
      action={
        <Button
          icon="refresh-cw"
          busyLabel={isChecking ? 'Buscando…' : null}
          onClick={() => void check()}
        >
          Buscar de nuevo
        </Button>
      }
    />
  );
}
