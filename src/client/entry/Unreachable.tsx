import { useState } from 'react';
import { useClientState, useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { EntryLayout } from './EntryLayout';

export function Unreachable() {
  const { store } = useServices();
  const { phase, problem } = useClientState();
  const [isRetrying, setIsRetrying] = useState(false);
  const isBroken = phase === 'broken';

  const retry = async () => {
    setIsRetrying(true);
    await store.resumeSync();
    setIsRetrying(false);
  };

  return (
    <EntryLayout
      title={isBroken ? 'La app no pudo abrir' : 'No pudimos traer tus datos'}
      lead={
        problem ??
        'Ya entraste, pero falta descargar tu espacio por primera vez. Revisá tu internet y probá de nuevo.'
      }
    >
      <Button
        variant="primary"
        isBlock
        isLarge
        busyLabel={isRetrying ? 'Probando…' : null}
        onClick={() => (isBroken ? window.location.reload() : void retry())}
      >
        Probar de nuevo
      </Button>
    </EntryLayout>
  );
}
