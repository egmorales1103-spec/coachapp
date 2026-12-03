import { type FormEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { SelectField } from '../components/SelectField';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
import styles from './ContactsScreen.module.css';
import {
  type ContactField,
  type ContactFormFeedback,
  type ContactFormValues,
  contactCountLabel,
  contactDraftFrom,
  EMPTY_CONTACT_FORM,
  EMPTY_LIST_DESCRIPTION,
  EMPTY_LIST_TITLE,
  failureMessage,
  feedbackFromErrors,
  fieldToFocusAfterSave,
  formatPhone,
  initialOf,
  LIST_ERROR_TITLE,
  LIST_UNEXPECTED_MESSAGE,
  NAME_HINT,
  NO_FEEDBACK,
  ORIGIN_OPTIONS,
  originFromOptionValue,
  PHONE_HINT,
  SAVE_UNEXPECTED_MESSAGE,
  stageLabel,
  stageTone,
} from './contacts-view';

export function ContactsScreen() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [form, setForm] = useState<ContactFormValues>(EMPTY_CONTACT_FORM);
  const [feedback, setFeedback] = useState<ContactFormFeedback>(NO_FEEDBACK);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const originSelectRef = useRef<HTMLSelectElement>(null);
  const fieldRefs: Record<ContactField, RefObject<HTMLInputElement | HTMLSelectElement | null>> = {
    name: nameInputRef,
    phone: phoneInputRef,
    origin: originSelectRef,
  };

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

  function updateField<Field extends keyof ContactFormValues>(
    field: Field,
    value: ContactFormValues[Field],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
    if (field === 'phone') {
      setFeedback((current) => ({ ...current, duplicateWarning: null }));
    }
  }

  async function saveContact(confirmDuplicate: boolean) {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    let nextFeedback = NO_FEEDBACK;
    setFeedback(nextFeedback);
    try {
      const result = await window.api.createContact(contactDraftFrom(form, confirmDuplicate));
      if (result.ok) {
        setForm(EMPTY_CONTACT_FORM);
        await loadContacts();
      } else {
        nextFeedback = feedbackFromErrors(result.errors, SAVE_UNEXPECTED_MESSAGE);
      }
    } catch {
      nextFeedback = { ...NO_FEEDBACK, formError: SAVE_UNEXPECTED_MESSAGE };
    } finally {
      setFeedback(nextFeedback);
      isSavingRef.current = false;
      setIsSaving(false);
      fieldRefs[fieldToFocusAfterSave(nextFeedback)].current?.focus();
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveContact(false);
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

      {feedback.formError && <Notice tone="error" title={feedback.formError} />}
      {feedback.duplicateWarning && (
        <Notice
          tone="warning"
          title={feedback.duplicateWarning}
          action={<Button onClick={() => void saveContact(true)}>Guardar igual</Button>}
        />
      )}

      <form className={styles.addForm} onSubmit={handleSubmit} noValidate>
        <TextField
          ref={nameInputRef}
          label="Nombre del contacto"
          placeholder="Ej.: Ana Pérez"
          autoComplete="off"
          hint={NAME_HINT}
          error={feedback.fieldErrors.name}
          value={form.name}
          onChange={(event) => updateField('name', event.target.value)}
        />
        <TextField
          ref={phoneInputRef}
          label="Teléfono"
          placeholder="Ej.: 8834 1201"
          autoComplete="off"
          inputMode="tel"
          hint={PHONE_HINT}
          error={feedback.fieldErrors.phone}
          value={form.phone}
          onChange={(event) => updateField('phone', event.target.value)}
        />
        <SelectField
          ref={originSelectRef}
          label="Origen"
          options={ORIGIN_OPTIONS}
          error={feedback.fieldErrors.origin}
          value={form.origin}
          onChange={(event) => updateField('origin', originFromOptionValue(event.target.value))}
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
                  <div>
                    <span className={styles.name}>{contact.name}</span>
                    {contact.phone && (
                      <span className={styles.phone}>{formatPhone(contact.phone)}</span>
                    )}
                  </div>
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
