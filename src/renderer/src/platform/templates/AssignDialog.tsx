import { useEffect, useState } from 'react';
import type { Contact } from '../../../../shared/contact';
import type { Program } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import { TextField } from '../../components/TextField';
import { filterContacts } from '../../contacts/contact-search';
import { initialOf } from '../../contacts/contacts-view';
import { platformApi } from '../shared/platform-api';
import { type Load, loadFrom, request } from '../shared/request';
import styles from './Pickers.module.css';
import { PROGRAM_ACTION_UNEXPECTED_MESSAGE, PROGRAMS_UNEXPECTED_MESSAGE } from './programs-view';

type AssignDialogProps = {
  program: Program;
  onClose: () => void;
  onAssigned: (contact: Contact) => void;
};

export function AssignDialog({ program, onClose, onAssigned }: AssignDialogProps) {
  const [load, setLoad] = useState<Load<Contact[]>>({ status: 'loading' });
  const [query, setQuery] = useState('');
  const [assigningId, setAssigningId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void request(() => window.api.listContacts(), PROGRAMS_UNEXPECTED_MESSAGE).then((outcome) => {
      if (isCurrent) setLoad(loadFrom(outcome));
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  async function assign(contact: Contact) {
    if (assigningId !== null) return;
    setAssigningId(contact.id);
    setError(null);
    const outcome = await request(
      () => platformApi.assignProgram({ id: program.id, contactId: contact.id }),
      PROGRAM_ACTION_UNEXPECTED_MESSAGE,
    );
    setAssigningId(null);
    if (outcome.ok) onAssigned(contact);
    else setError(outcome.message);
  }

  const clients =
    load.status === 'loaded' ? load.value.filter(({ stage }) => stage === 'cliente') : [];
  const visibleClients = filterContacts(clients, query);

  return (
    <Dialog
      title={`Asignar «${program.name}»`}
      onClose={onClose}
      actions={<Button onClick={onClose}>Cancelar</Button>}
    >
      <p>
        Se crea una copia para el cliente. Si después cambiás la plantilla, su copia queda igual.
        {program.kind === 'diet' && ' Si ya tiene una dieta, esta la reemplaza.'}
      </p>
      {error && <Notice tone="error" title={error} />}
      {load.status === 'loading' && <p role="status">Cargando…</p>}
      {load.status === 'failed' && (
        <Notice tone="error" title="No se pudieron cargar tus clientes." detail={load.message} />
      )}
      {load.status === 'loaded' && clients.length === 0 && (
        <p>Todavía no tenés clientes. Convertí un contacto en cliente para asignarle esto.</p>
      )}
      {clients.length > 0 && (
        <>
          <TextField
            label="Buscar cliente"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <ul className={styles.options}>
            {visibleClients.map((contact) => (
              <li key={contact.id}>
                <button
                  type="button"
                  className={styles.option}
                  aria-busy={assigningId === contact.id || undefined}
                  onClick={() => void assign(contact)}
                >
                  <span className={styles.initial} aria-hidden="true">
                    {initialOf(contact.name)}
                  </span>
                  <span className={styles.optionName}>{contact.name}</span>
                  <Icon name="chevron-right" />
                </button>
              </li>
            ))}
          </ul>
          {visibleClients.length === 0 && <p role="status">Ningún cliente coincide.</p>}
        </>
      )}
    </Dialog>
  );
}
