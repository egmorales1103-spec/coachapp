import { useState, useSyncExternalStore } from 'react';
import { countOf, formatDayWithArticle } from '../format';
import { useClientState, useServices, useToday } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Message } from '../ui/Message';
import { ActionRow, Row } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { List, Section } from '../ui/Surface';
import { deletionRequestedOn } from './account-view';
import styles from './DataSection.module.css';
import { saveFile } from './save-file';

const EXPORT_NAME = 'mis-datos-coachdesk.json';

type OpenSheet = 'install' | 'export' | 'deletion' | 'sign-out' | null;

function InstallSheet({ onClose }: { onClose: () => void }) {
  const { install } = useServices();
  const option = install.option();
  return (
    <Sheet title="Instalar la app" onClose={onClose}>
      {option === 'ios' ? (
        <ol className={styles.steps}>
          <li>Abrí esta página en Safari y tocá el botón Compartir.</li>
          <li>Elegí «Agregar a inicio».</li>
          <li>
            Abrí la app desde tu pantalla de inicio y entrá con el mismo código: el iPhone no
            comparte la sesión entre Safari y la app.
          </li>
        </ol>
      ) : (
        <ol className={styles.steps}>
          <li>Abrí el menú de tu navegador.</li>
          <li>Elegí «Instalar app» o «Agregar a pantalla de inicio».</li>
        </ol>
      )}
    </Sheet>
  );
}

function ExportSheet({ onClose }: { onClose: () => void }) {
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

function DeletionSheet({ onClose }: { onClose: () => void }) {
  const { store } = useServices();
  const request = async () => {
    await store.record({
      type: 'deletion-request',
      id: crypto.randomUUID(),
      requestedAt: new Date().toISOString(),
    });
    store.announce('Tu pedido quedó registrado.');
    onClose();
  };
  return (
    <Sheet
      title="¿Pedir que borren tus datos?"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" isBlock onClick={() => void request()}>
            Pedir el borrado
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
      </div>
    </Sheet>
  );
}

function SignOutSheet({ onClose }: { onClose: () => void }) {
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

export function DataSection() {
  const { install } = useServices();
  const { events } = useClientState();
  const today = useToday();
  const installOption = useSyncExternalStore(install.subscribe, install.option);
  const [openSheet, setOpenSheet] = useState<OpenSheet>(null);
  const deletionDate = deletionRequestedOn(events);
  const close = () => setOpenSheet(null);
  return (
    <Section title="App y datos">
      <List>
        {installOption !== 'installed' && (
          <ActionRow
            icon="smartphone"
            title="Instalar la app"
            detail="Abrila desde tu pantalla de inicio"
            opensDialog={installOption !== 'prompt'}
            onSelect={() =>
              installOption === 'prompt' ? void install.show() : setOpenSheet('install')
            }
          />
        )}
        <ActionRow
          icon="download"
          title="Descargar mis datos"
          opensDialog
          onSelect={() => setOpenSheet('export')}
        />
        {deletionDate ? (
          <Row
            icon="trash-2"
            title="Pediste borrar tus datos"
            detail={`Lo pediste ${formatDayWithArticle(deletionDate, today)}. Falta que tu coach lo cumpla.`}
          />
        ) : (
          <ActionRow
            icon="trash-2"
            title="Pedir que borren mis datos"
            opensDialog
            onSelect={() => setOpenSheet('deletion')}
          />
        )}
        <ActionRow
          icon="log-out"
          title="Cerrar sesión"
          opensDialog
          onSelect={() => setOpenSheet('sign-out')}
        />
      </List>
      {openSheet === 'install' && <InstallSheet onClose={close} />}
      {openSheet === 'export' && <ExportSheet onClose={close} />}
      {openSheet === 'deletion' && <DeletionSheet onClose={close} />}
      {openSheet === 'sign-out' && <SignOutSheet onClose={close} />}
    </Section>
  );
}
