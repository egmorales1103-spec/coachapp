import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import type { ContactDraft } from '../../../shared/ipc';
import type { Result } from '../../../shared/result';
import type { IconName } from '../assets/icons/lucide-icons';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { SelectField } from '../components/SelectField';
import { TextField } from '../components/TextField';
import styles from './ContactForm.module.css';
import {
  type ContactField,
  type ContactFormFeedback,
  type ContactFormValues,
  contactDraftFrom,
  feedbackFromErrors,
  fieldToFocusAfterSave,
  NAME_HINT,
  NO_FEEDBACK,
  ORIGIN_OPTIONS,
  originFromOptionValue,
  PHONE_HINT,
  SAVE_UNEXPECTED_MESSAGE,
} from './contacts-view';

type ContactFormProps = {
  initialValues: ContactFormValues;
  submit: (draft: ContactDraft) => Promise<Result<Contact>>;
  onSaved: (contact: Contact) => Promise<void> | void;
  submitIcon?: IconName;
  onCancel?: () => void;
  focusNameOnMount?: boolean;
};

export function ContactForm({
  initialValues,
  submit,
  onSaved,
  submitIcon,
  onCancel,
  focusNameOnMount = false,
}: ContactFormProps) {
  const [form, setForm] = useState<ContactFormValues>(initialValues);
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

  useEffect(() => {
    if (focusNameOnMount) nameInputRef.current?.focus();
  }, [focusNameOnMount]);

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
      const result = await submit(contactDraftFrom(form, confirmDuplicate));
      if (result.ok) {
        setForm(initialValues);
        await onSaved(result.value);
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

  return (
    <>
      {feedback.formError && <Notice tone="error" title={feedback.formError} />}
      {feedback.duplicateWarning && (
        <Notice
          tone="warning"
          title={feedback.duplicateWarning}
          action={<Button onClick={() => void saveContact(true)}>Guardar igual</Button>}
        />
      )}

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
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
          icon={submitIcon}
          isLoading={isSaving}
          loadingLabel="Guardando…"
        >
          Guardar
        </Button>
        {onCancel && (
          <Button onClick={onCancel} disabled={isSaving}>
            Cancelar
          </Button>
        )}
      </form>
    </>
  );
}
