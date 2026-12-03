import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Tag } from '../components/Tag';
import styles from './ContactDetail.module.css';
import { ContactForm } from './ContactForm';
import {
  contactFormValuesFrom,
  DETAIL_UNEXPECTED_MESSAGE,
  type DetailLoadFailure,
  detailLoadFailure,
  formatCreatedOn,
  formatPhone,
  NO_ORIGIN_LABEL,
  NO_PHONE_LABEL,
  originLabel,
  stageLabel,
  stageTone,
} from './contacts-view';

type DetailState =
  | { status: 'loading' }
  | { status: 'failed'; failure: DetailLoadFailure }
  | { status: 'loaded'; contact: Contact };

type ContactDetailProps = {
  id: number;
  onBack: () => void;
};

export function ContactDetail({ id, onBack }: ContactDetailProps) {
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [isEditing, setIsEditing] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const loadContact = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const result = await window.api.getContact({ id });
      setState(
        result.ok
          ? { status: 'loaded', contact: result.value }
          : { status: 'failed', failure: detailLoadFailure(result.errors) },
      );
    } catch {
      setState({
        status: 'failed',
        failure: { message: DETAIL_UNEXPECTED_MESSAGE, canRetry: true },
      });
    }
  }, [id]);

  useEffect(() => {
    void loadContact();
  }, [loadContact]);

  useEffect(() => {
    if (state.status === 'loaded' && !isEditing) titleRef.current?.focus();
  }, [state.status, isEditing]);

  const backButton = <Button onClick={onBack}>Volver a contactos</Button>;

  if (state.status === 'failed') {
    return (
      <section className={styles.detail} aria-label="Detalle del contacto">
        <Notice
          tone="error"
          title={state.failure.message}
          action={
            <div className={styles.actions}>
              {state.failure.canRetry && (
                <Button icon="refresh-cw" onClick={() => void loadContact()}>
                  Reintentar
                </Button>
              )}
              {backButton}
            </div>
          }
        />
      </section>
    );
  }

  if (state.status === 'loading') {
    return (
      <section className={styles.detail} aria-label="Detalle del contacto" aria-busy="true">
        <div className={styles.actions}>{backButton}</div>
        <p className={styles.loading}>Cargando…</p>
      </section>
    );
  }

  const { contact } = state;

  function finishEditing(saved: Contact) {
    setState({ status: 'loaded', contact: saved });
    setIsEditing(false);
  }

  return (
    <section className={styles.detail} aria-labelledby="contact-detail-title">
      <div className={styles.actions}>{backButton}</div>
      <header className={styles.header}>
        <h1 id="contact-detail-title" ref={titleRef} tabIndex={-1}>
          {contact.name}
        </h1>
        <Tag tone={stageTone(contact.stage)}>{stageLabel(contact.stage)}</Tag>
      </header>

      <dl className={styles.facts}>
        <dt>Teléfono</dt>
        <dd className={contact.phone ? styles.phone : undefined}>
          {contact.phone ? formatPhone(contact.phone) : NO_PHONE_LABEL}
        </dd>
        <dt>Origen</dt>
        <dd>{contact.origin ? originLabel(contact.origin) : NO_ORIGIN_LABEL}</dd>
        <dt>Fecha de alta</dt>
        <dd>{formatCreatedOn(contact.created_on)}</dd>
      </dl>

      {isEditing ? (
        <ContactForm
          initialValues={contactFormValuesFrom(contact)}
          submit={(draft) => window.api.updateContact({ ...draft, id: contact.id })}
          onSaved={finishEditing}
          onCancel={() => setIsEditing(false)}
          focusNameOnMount
        />
      ) : (
        <div className={styles.actions}>
          <Button onClick={() => setIsEditing(true)}>Editar datos</Button>
        </div>
      )}
    </section>
  );
}
