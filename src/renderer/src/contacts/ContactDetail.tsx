import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { MembershipsSection } from '../memberships/MembershipsSection';
import { ClientSpaceSection } from '../platform/client/ClientSpaceSection';
import { useRequestLeave } from '../platform/shared/LeaveGuard';
import { usePlatform } from '../platform/shared/PlatformProvider';
import { ProgramBuilder, type ProgramEditing } from '../platform/templates/ProgramBuilder';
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
} from './contacts-view';
import { FollowUpSection } from './FollowUpSection';
import { StageSection } from './StageSection';

type DetailState =
  | { status: 'loading' }
  | { status: 'failed'; failure: DetailLoadFailure }
  | { status: 'loaded'; contact: Contact };

type ContactDetailProps = {
  id: number;
  onBack: () => void;
  backLabel?: string;
  onGoToPlans: () => void;
};

export function ContactDetail({
  id,
  onBack,
  backLabel = 'Volver a contactos',
  onGoToPlans,
}: ContactDetailProps) {
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [isEditing, setIsEditing] = useState(false);
  const [stageSectionChanges, setStageSectionChanges] = useState(0);
  const [membershipsStageChanges, setMembershipsStageChanges] = useState(0);
  const [programEditing, setProgramEditing] = useState<ProgramEditing | null>(null);
  const [returnsToClientSpace, setReturnsToClientSpace] = useState(false);
  const { isClientAccessEnabled } = usePlatform();
  const requestLeave = useRequestLeave();
  const titleRef = useRef<HTMLHeadingElement>(null);

  const fetchContact = useCallback(async () => {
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

  const loadContact = useCallback(async () => {
    setState({ status: 'loading' });
    await fetchContact();
  }, [fetchContact]);

  const refreshContact = useCallback(() => {
    setStageSectionChanges((count) => count + 1);
    void fetchContact();
  }, [fetchContact]);

  useEffect(() => {
    void loadContact();
  }, [loadContact]);

  useEffect(() => {
    if (state.status === 'loaded' && !isEditing) titleRef.current?.focus();
  }, [state.status, isEditing]);

  const focusTitle = useCallback(() => titleRef.current?.focus(), []);

  const backButton = <Button onClick={() => requestLeave(onBack)}>{backLabel}</Button>;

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

  function showSaved(saved: Contact) {
    setState({ status: 'loaded', contact: saved });
  }

  function showStageSectionChange(saved: Contact) {
    setStageSectionChanges((count) => count + 1);
    showSaved(saved);
  }

  function showMembershipsContact(saved: Contact) {
    if (saved.stage !== contact.stage) setMembershipsStageChanges((count) => count + 1);
    showSaved(saved);
  }

  function finishEditing(saved: Contact) {
    showSaved(saved);
    setIsEditing(false);
  }

  function openProgram(editing: ProgramEditing) {
    requestLeave(() => {
      setIsEditing(false);
      setProgramEditing(editing);
      setReturnsToClientSpace(true);
    });
  }

  if (programEditing) {
    return (
      <ProgramBuilder
        editing={programEditing}
        owner={contact}
        backLabel={`Volver a la ficha de ${contact.name}`}
        onBack={() => setProgramEditing(null)}
      />
    );
  }

  return (
    <section className={styles.detail} aria-labelledby="contact-detail-title">
      <div className={styles.actions}>{backButton}</div>
      <header className={styles.header}>
        <h1 id="contact-detail-title" ref={titleRef} tabIndex={-1}>
          {contact.name}
        </h1>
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

      <StageSection
        key={`stage-${membershipsStageChanges}`}
        contact={contact}
        onChanged={showStageSectionChange}
        onReload={() => void loadContact()}
        onRefresh={refreshContact}
        onGoToPlans={onGoToPlans}
      />
      {isClientAccessEnabled && (
        <ClientSpaceSection
          contact={contact}
          isClient={contact.stage === 'cliente'}
          focusOnMount={returnsToClientSpace}
          onEditProgram={openProgram}
        />
      )}
      <MembershipsSection
        key={`memberships-${stageSectionChanges}`}
        contactId={contact.id}
        stage={contact.stage}
        onStageChanged={showMembershipsContact}
        onHiddenAfterRetry={focusTitle}
      />
      <FollowUpSection key={contact.stage} contactId={contact.id} />

      {isEditing ? (
        <ContactForm
          initialValues={contactFormValuesFrom(contact)}
          submit={(draft) => window.api.updateContact({ ...draft, id: contact.id })}
          onSaved={finishEditing}
          onCancel={() => setIsEditing(false)}
          focusNameOnMount
          guardsChanges
        />
      ) : (
        <div className={styles.actions}>
          <Button onClick={() => setIsEditing(true)}>Editar datos</Button>
        </div>
      )}
    </section>
  );
}
