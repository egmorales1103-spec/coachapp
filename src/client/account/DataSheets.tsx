import { useState } from 'react';
import { countOf } from '../format';
import { useClientState, useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import { Sheet } from '../ui/Sheet';
import styles from './DataSection.module.css';
import { saveFile } from './save-file';

const EXPORT_NAME = 'mis-datos-coachdesk.json';

export function ExportSheet({ onClose }: { onClose: () => void }) {
  const { store } = useServices();
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setIsPreparing(true);
    setError(null);
    const result = await store.exportData();
    setIsPreparing(false);
    if (!result.ok) {
      setError(result.errors[0]?.message ?? null);
      return;
    }
    saveFile(result.value, EXPORT_NAME);
    store.announce('Descarga lista.');
    onClose();
  };
  return (
    <Sheet
      title="Descargar mis datos"
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          isBlock
          isLarge
          icon="download"
          busyLabel={isPreparing ? 'Preparando…' : null}
          onClick={() => void download()}
        >
          Descargar
        </Button>
      }
    >
      <div className={styles.explanation}>
        <p>
          Es un archivo con todo lo que el servidor guarda de vos: lo que publicó tu coach, tus
          registros y tu permiso.
        </p>
        <p>Lo que tu coach guarda solo en su computadora se lo pedís directamente.</p>
        {error && <Message tone="error" title="No se pudo descargar" detail={error} />}
      </div>
    </Sheet>
  );
}

export function DeletionSheet({ onClose }: { onClose: () => void }) {
  const { store } = useServices();
  const [isRequesting, setIsRequesting] = useState(false);
  const [isAtRisk, setIsAtRisk] = useState(false);
  const request = async () => {
    setIsRequesting(true);
    setIsAtRisk(false);
    try {
      const result = await store.requestDeletion();
      if (result !== 'at-risk') {
        store.announce(
          result === 'confirmed'
            ? 'Tu pedido quedó registrado.'
            : 'Tu pedido está guardado en este dispositivo. Falta enviarlo.',
        );
        onClose();
        return;
      }
      setIsAtRisk(true);
    } catch (error) {
      setIsAtRisk(true);
      throw error;
    } finally {
      setIsRequesting(false);
    }
  };
  return (
    <Sheet
      title="¿Pedir que borren tus datos?"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="danger"
            isBlock
            busyLabel={isRequesting ? 'Enviando…' : null}
            onClick={() => void request()}
          >
            {isAtRisk ? 'Probar de nuevo' : 'Pedir el borrado'}
          </Button>
          <Button isBlock onClick={onClose}>
            Cancelar
          </Button>
        </>
      }
    >
      <div className={styles.explanation}>
        <p>
          Tu coach recibe el pedido. Cuando lo cumpla, perdés el acceso a la app y se borra lo que
          el servidor tiene de vos.
        </p>
        <p>Si querés una copia, descargala antes. Los cobros quedan en el registro de tu coach.</p>
        {isAtRisk && (
          <Message
            tone="error"
            title="Tu pedido todavía no quedó guardado"
            detail="Este dispositivo no lo pudo guardar y tampoco llegó al servidor. No cerrés la app: revisá tu internet o liberá espacio y probá de nuevo."
          />
        )}
      </div>
    </Sheet>
  );
}

export function SignOutSheet({ onClose }: { onClose: () => void }) {
  const { store } = useServices();
  const { queue, workout } = useClientState();
  const [isSending, setIsSending] = useState(false);
  const unsent = queue.length;
  const send = async () => {
    setIsSending(true);
    await store.resumeSync();
    setIsSending(false);
  };
  return (
    <Sheet
      title="¿Cerrar la sesión?"
      onClose={onClose}
      footer={
        <>
          {unsent > 0 && (
            <Button
              variant="primary"
              isBlock
              busyLabel={isSending ? 'Enviando…' : null}
              onClick={() => void send()}
            >
              Enviar ahora
            </Button>
          )}
          <Button variant="danger" isBlock onClick={() => void store.signOut()}>
            {unsent > 0 || workout ? 'Cerrar y perderlos' : 'Cerrar sesión'}
          </Button>
          <Button isBlock onClick={onClose}>
            Cancelar
          </Button>
        </>
      }
    >
      <div className={styles.explanation}>
        {unsent > 0 && (
          <Message
            tone="warning"
            title={`Tenés ${countOf(unsent, 'registro', 'registros')} sin enviar`}
            detail="Si cerrás ahora, se pierden y tu coach no los va a ver."
          />
        )}
        {workout && (
          <Message
            tone="warning"
            title="Tenés un entrenamiento a medias"
            detail={`${workout.dayName}: ${countOf(workout.sets.length, 'serie registrada', 'series registradas')}. Si cerrás ahora, se pierde.`}
          />
        )}
        <p>
          Se borra todo de este dispositivo. Para volver a entrar vas a necesitar un código de tu
          coach.
        </p>
      </div>
    </Sheet>
  );
}
