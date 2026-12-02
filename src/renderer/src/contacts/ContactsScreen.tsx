import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
import styles from './ContactsScreen.module.css';
import {
  contactCountLabel,
  EMPTY_LIST_DESCRIPTION,
  EMPTY_LIST_TITLE,
  failureMessage,
  initialOf,
  LIST_ERROR_TITLE,
  LIST_UNEXPECTED_MESSAGE,
  NAME_HINT,
  SAVE_UNEXPECTED_MESSAGE,
  stageLabel,
  stageTone,
} from './contacts-view';

export function ContactsScreen() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const loadContacts = useCallback(async () => {
    try {
      const result = await window.api.listContacts();
      if (result.ok) {
        setContacts(result.value);
        setListError(null);
      } else {
        setListError(failureMessage(result, LIST_UNEXPECTED_MESSAGE));
      }
    } catch {
      setListError(LIST_UNEXPECTED_MESSAGE);
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      const result = await window.api.createContact({ name });
      if (result.ok) {
        setName('');
        await loadContacts();
      } else {
        setSaveError(failureMessage(result, SAVE_UNEXPECTED_MESSAGE));
      }
    } catch {
      setSaveError(SAVE_UNEXPECTED_MESSAGE);
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
      nameInputRef.current?.focus();
    }
  }

  let countLabel = 'Cargando…';
  if (listError) countLabel = 'Sin datos';
  else if (contacts) countLabel = contactCountLabel(contacts.length);

  return (
    <section className={styles.screen} aria-labelledby="contacts-title">
      <header>
        <h1 id="contacts-title">Contactos</h1>
        <p className={styles.count}>{countLabel}</p>
      </header>

      <form className={styles.addForm} onSubmit={handleSubmit} noValidate>
        <TextField
          ref={nameInputRef}
          label="Nombre del contacto"
          placeholder="Ej.: Ana Pérez"
          autoComplete="off"
          hint={NAME_HINT}
          error={saveError}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="submit"
          variant="primary"
          icon="plus"
          isLoading={isSaving}
          loadingLabel="Guardando…"
        >
          Guardar
        </Button>
      </form>

      {listError && (
        <Notice
          tone="error"
          title={LIST_ERROR_TITLE}
          detail={listError}
          action={
            <Button icon="refresh-cw" onClick={() => void loadContacts()}>
              Reintentar
            </Button>
          }
        />
      )}
      {!listError && contacts?.length === 0 && (
        <EmptyState
          icon="user-round-plus"
          title={EMPTY_LIST_TITLE}
          description={EMPTY_LIST_DESCRIPTION}
        />
      )}
      {!listError && contacts && contacts.length > 0 && (
        <Table label="Contactos" headers={['Contacto', 'Etapa']}>
          {contacts.map((contact) => (
            <tr key={contact.id}>
              <td>
                <div className={styles.person}>
                  <span className={styles.initial} aria-hidden="true">
                    {initialOf(contact.name)}
                  </span>
                  <span className={styles.name}>{contact.name}</span>
                </div>
              </td>
              <td>
                <Tag tone={stageTone(contact.stage)}>{stageLabel(contact.stage)}</Tag>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
