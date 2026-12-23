import { useState } from 'react';
import { useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Icon, type IconName } from '../ui/Icon';
import { Message } from '../ui/Message';
import styles from './ConsentScreen.module.css';
import { EntryLayout } from './EntryLayout';

const TERMS: readonly { icon: IconName; title: string; detail: string }[] = [
  {
    icon: 'list-ordered',
    title: 'Qué se guarda',
    detail:
      'Tu nombre, las rutinas, la dieta y los planes que publica tu coach y, si los comparte, tu membresía y tus cobros. También lo que registrás aquí: entrenamientos, comidas marcadas y planes pedidos.',
  },
  {
    icon: 'check',
    title: 'Para qué',
    detail: 'Para que sigás tu plan y tu coach vea cómo vas. Nada más.',
  },
  {
    icon: 'eye',
    title: 'Quién lo ve',
    detail:
      'Vos y tu coach. Se guarda en este dispositivo, en el servidor de la app y en la computadora de tu coach.',
  },
  {
    icon: 'download',
    title: 'Pedir una copia',
    detail: 'Descargás todo lo que guarda el servidor desde Cuenta, cuando querás.',
  },
  {
    icon: 'trash-2',
    title: 'Borrarlo',
    detail:
      'Lo pedís desde Cuenta y tu coach recibe el aviso. Es también la forma de retirar este permiso.',
  },
];

export function ConsentScreen() {
  const { store } = useServices();
  const [isAccepting, setIsAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async () => {
    setIsAccepting(true);
    setError(null);
    const result = await store.acceptConsent();
    if (result.ok) return;
    setIsAccepting(false);
    setError(result.errors[0]?.message ?? null);
  };

  return (
    <EntryLayout
      title="Antes de empezar, tus datos"
      lead="Leé esto con calma. Si no aceptás, no se muestra ni se guarda nada tuyo aquí."
    >
      <ul className={styles.terms}>
        {TERMS.map(({ icon, title, detail }) => (
          <li key={title}>
            <Icon name={icon} />
            <div>
              <h2>{title}</h2>
              <p>{detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className={styles.advice}>
        <Message
          title="No escribás datos de salud"
          detail="La app no pide lesiones, enfermedades, peso ni medidas. Eso habláselo a tu coach en persona."
        />
      </div>
      {error && (
        <div className={styles.advice}>
          <Message tone="error" title="No se pudo guardar tu respuesta" detail={error} />
        </div>
      )}
      <div className={styles.actions}>
        <Button
          variant="primary"
          isBlock
          isLarge
          busyLabel={isAccepting ? 'Guardando…' : null}
          onClick={() => void accept()}
        >
          Acepto y quiero entrar
        </Button>
        <Button variant="quiet" isBlock disabled={isAccepting} onClick={() => void store.signOut()}>
          No acepto, salir
        </Button>
      </div>
    </EntryLayout>
  );
}
