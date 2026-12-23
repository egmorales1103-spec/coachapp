import { useState } from 'react';
import { parseInvitationCode } from '../../shared/platform/access';
import { useServices, useSnapshot } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import styles from './ConsentScreen.module.css';
import { EntryLayout } from './EntryLayout';

interface AlreadyInsideProps {
  code: string;
  onResolved: () => void;
}

export function AlreadyInside({ code, onResolved }: AlreadyInsideProps) {
  const { store } = useServices();
  const name = useSnapshot()?.clientName;
  const [isEntering, setIsEntering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enterWithCode = async () => {
    const parsed = parseInvitationCode(code);
    if (!parsed.ok) {
      setError(parsed.errors[0]?.message ?? null);
      return;
    }
    setIsEntering(true);
    setError(null);
    try {
      const result = await store.enter(parsed.value);
      if (result.ok) onResolved();
      else setError(result.errors[0]?.message ?? null);
    } finally {
      setIsEntering(false);
    }
  };

  return (
    <EntryLayout
      title="Ya habías entrado"
      lead={
        name
          ? `En este dispositivo está abierto el espacio de ${name}. No hace falta usar el código otra vez.`
          : 'En este dispositivo ya hay un espacio abierto. No hace falta usar el código otra vez.'
      }
    >
      {error && (
        <div className={styles.advice}>
          <Message tone="error" title="No se pudo usar el código" detail={error} />
        </div>
      )}
      <div className={styles.actions}>
        <Button variant="primary" isBlock isLarge disabled={isEntering} onClick={onResolved}>
          {name ? `Seguir como ${name.split(' ')[0]}` : 'Seguir'}
        </Button>
        <Button
          variant="quiet"
          isBlock
          busyLabel={isEntering ? 'Entrando…' : null}
          onClick={() => void enterWithCode()}
        >
          Soy otra persona: usar el código nuevo
        </Button>
      </div>
    </EntryLayout>
  );
}
