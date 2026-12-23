import { useState, useSyncExternalStore } from 'react';
import { asksDeletion } from '../data/local-records';
import { formatDayWithArticle } from '../format';
import { useClientState, useServices, useToday } from '../shell/client-context';
import { ActionRow, Row } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { List, Section } from '../ui/Surface';
import { deletionRequestedOn } from './account-view';
import styles from './DataSection.module.css';
import { DeletionSheet, ExportSheet, SignOutSheet } from './DataSheets';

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
            Abrí la app desde tu pantalla de inicio. Si te pide entrar, usá el mismo código; si ya
            venció, pedile otro a tu coach.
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

export function DataSection() {
  const { install } = useServices();
  const { events, queue } = useClientState();
  const today = useToday();
  const installOption = useSyncExternalStore(install.subscribe, install.option);
  const [openSheet, setOpenSheet] = useState<OpenSheet>(null);
  const deletionDate = deletionRequestedOn(events);
  const isWaitingToSend = asksDeletion(queue.map(({ event }) => event));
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
            detail={`Lo pediste ${formatDayWithArticle(deletionDate, today)}. ${
              isWaitingToSend
                ? 'Falta enviarlo: no cerrés la sesión hasta que haya conexión.'
                : 'Falta que tu coach lo cumpla.'
            }`}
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
