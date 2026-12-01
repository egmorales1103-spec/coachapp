import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import {
  EMPTY_LIST_MESSAGE,
  failureMessage,
  LIST_UNEXPECTED_MESSAGE,
  SAVE_UNEXPECTED_MESSAGE,
  stageLabel,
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
        nameInputRef.current?.focus();
      } else {
        setSaveError(failureMessage(result, SAVE_UNEXPECTED_MESSAGE));
      }
    } catch {
      setSaveError(SAVE_UNEXPECTED_MESSAGE);
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <section>
      <form onSubmit={handleSubmit}>
        <label htmlFor="contact-name">Nombre</label>
        <input
          id="contact-name"
          ref={nameInputRef}
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-describedby={saveError ? 'contact-name-error' : undefined}
          aria-invalid={saveError ? true : undefined}
        />
        <button type="submit" disabled={isSaving}>
          Guardar
        </button>
        {saveError && (
          <p id="contact-name-error" role="alert">
            {saveError}
          </p>
        )}
      </form>

      {listError && (
        <div role="alert">
          <p>{listError}</p>
          <button type="button" onClick={() => void loadContacts()}>
            Reintentar
          </button>
        </div>
      )}
      {!listError && contacts?.length === 0 && <p>{EMPTY_LIST_MESSAGE}</p>}
      {contacts && contacts.length > 0 && (
        <ul aria-label="Contactos">
          {contacts.map((contact) => (
            <li key={contact.id}>
              {contact.name} · {stageLabel(contact.stage)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
