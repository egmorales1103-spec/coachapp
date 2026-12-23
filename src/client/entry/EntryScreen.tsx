import { type FormEvent, useId, useState } from 'react';
import { parseInvitationCode } from '../../shared/platform/access';
import { countOf } from '../format';
import { useClientState, useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Message } from '../ui/Message';
import { EntryLayout } from './EntryLayout';
import styles from './EntryScreen.module.css';

const TITLES = {
  'first-visit': 'Entrá a tu espacio',
  'session-ended': 'Tu sesión terminó',
  'signed-out': 'Cerraste la sesión',
} as const;

const LEADS = {
  'first-visit': 'Abrí el enlace que te mandó tu coach, o escribí aquí el código.',
  'session-ended': 'Pedile un código nuevo a tu coach para volver a entrar.',
  'signed-out':
    'Tus datos ya no están en este dispositivo. Para volver, usá un código de tu coach.',
} as const;

interface EntryScreenProps {
  initialCode: string;
  onEntering: () => void;
}

export function EntryScreen({ initialCode, onEntering }: EntryScreenProps) {
  const { store } = useServices();
  const { entryReason, heldRecords, isOffline, isSignOutPending } = useClientState();
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);
  const [isEntering, setIsEntering] = useState(false);
  const fieldId = useId();
  const cameFromLink = initialCode !== '';

  const enter = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseInvitationCode(code);
    if (!parsed.ok) {
      setError(parsed.errors[0]?.message ?? null);
      return;
    }
    setError(null);
    setIsEntering(true);
    try {
      const result = await store.enter(parsed.value);
      if (result.ok) onEntering();
      else setError(result.errors[0]?.message ?? null);
    } finally {
      setIsEntering(false);
    }
  };

  return (
    <EntryLayout
      title={cameFromLink ? 'Tu coach te invitó' : TITLES[entryReason]}
      lead={
        cameFromLink
          ? 'Ya tenemos tu código. Entrá para ver tus rutinas, tu dieta y tus cobros.'
          : LEADS[entryReason]
      }
    >
      {isSignOutPending && (
        <div className={styles.held}>
          <Message
            title="Falta avisarle al servidor"
            detail="Tu sesión se cierra también allá en cuanto haya conexión. Dejá la app abierta o volvé a abrirla con internet."
          />
        </div>
      )}
      {heldRecords > 0 && (
        <div className={styles.held}>
          <Message
            tone="warning"
            title={`${countOf(heldRecords, 'registro quedó', 'registros quedaron')} sin enviar`}
            detail="Se envían cuando volvás a entrar a tu espacio. Si el espacio es otro, te avisamos antes de borrarlos."
          >
            <Button onClick={() => void store.discardHeld()}>Borrar ahora</Button>
          </Message>
        </div>
      )}
      <form
        aria-label="Entrar"
        className={styles.form}
        onSubmit={(event) => void enter(event)}
        noValidate
      >
        <div className={styles.field}>
          <label htmlFor={fieldId}>Código de invitación</label>
          <input
            id={fieldId}
            className={styles.input}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Ej.: 7K2M-9QXA-41TB-C8RW"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-invalid={error ? true : undefined}
            aria-describedby={`${fieldId}-help`}
          />
          {error ? (
            <p id={`${fieldId}-help`} role="alert" className={styles.error}>
              <Icon name="circle-alert" size={18} />
              {error}
            </p>
          ) : (
            <p id={`${fieldId}-help`} className={styles.hint}>
              {isOffline
                ? 'Sin conexión: para entrar la primera vez necesitás internet.'
                : 'Son 16 letras y números. Vence 72 horas después de creado.'}
            </p>
          )}
        </div>
        <Button
          type="submit"
          variant="primary"
          isBlock
          isLarge
          busyLabel={isEntering ? 'Entrando…' : null}
        >
          Entrar
        </Button>
      </form>
    </EntryLayout>
  );
}
