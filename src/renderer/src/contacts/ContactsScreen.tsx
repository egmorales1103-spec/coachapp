import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { NextFollowUp } from '../follow-ups/NextFollowUp';
import {
  FOLLOW_UPS_ERROR_TITLE,
  NEXT_FOLLOW_UP_COLUMN_TITLE,
  pendingByContact,
} from '../follow-ups/next-follow-up-view';
import { useContactsWithFollowUps } from '../follow-ups/use-contacts-with-follow-ups';
import { ContactDetail } from './ContactDetail';
import { ContactForm } from './ContactForm';
import { ContactSearchField } from './ContactSearchField';
import styles from './ContactsScreen.module.css';
import {
  CLEAR_SEARCH_LABEL,
  filterContacts,
  filteredCountLabel,
  isSearchActive,
  NO_SEARCH_RESULTS_DESCRIPTION,
  NO_SEARCH_RESULTS_TITLE,
} from './contact-search';
import {
  contactCountLabel,
  EMPTY_CONTACT_FORM,
  EMPTY_LIST_DESCRIPTION,
  EMPTY_LIST_TITLE,
  formatPhone,
  initialOf,
  LIST_ERROR_TITLE,
  stageLabel,
  stageTone,
} from './contacts-view';

type ContactsView = { view: 'list' } | { view: 'detail'; id: number };

type ContactsScreenProps = { onGoToPlans: () => void };

export function ContactsScreen({ onGoToPlans }: ContactsScreenProps) {
  const [screen, setScreen] = useState<ContactsView>({ view: 'list' });
  const [lastOpenedId, setLastOpenedId] = useState<number | null>(null);
  const { contactsLoad, followUpsLoad, reloadAll, reloadFollowUps } = useContactsWithFollowUps();
  const contacts = contactsLoad.status === 'loaded' ? contactsLoad.contacts : null;
  const listError = contactsLoad.status === 'failed' ? contactsLoad.message : null;
  const [searchQuery, setSearchQuery] = useState('');
  const lastOpenedButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (screen.view === 'list') lastOpenedButtonRef.current?.focus();
  }, [screen]);

  const visibleContacts = useMemo(
    () => (contacts ? filterContacts(contacts, searchQuery) : null),
    [contacts, searchQuery],
  );

  const followUpOfContact = useMemo(
    () => pendingByContact(followUpsLoad.status === 'loaded' ? followUpsLoad.pending.items : []),
    [followUpsLoad],
  );

  function clearSearch() {
    setSearchQuery('');
    searchInputRef.current?.focus();
  }

  async function handleCreated() {
    setSearchQuery('');
    await reloadAll();
  }

  function openDetail(id: number) {
    setLastOpenedId(id);
    setScreen({ view: 'detail', id });
  }

  function backToList() {
    setScreen({ view: 'list' });
    void reloadAll();
  }

  if (screen.view === 'detail') {
    return (
      <ContactDetail key={screen.id} id={screen.id} onBack={backToList} onGoToPlans={onGoToPlans} />
    );
  }

  let countLabel = 'Cargando…';
  if (listError) countLabel = 'Sin datos';
  else if (contacts && visibleContacts && isSearchActive(searchQuery))
    countLabel = filteredCountLabel(visibleContacts.length, contacts.length);
  else if (contacts) countLabel = contactCountLabel(contacts.length);

  return (
    <section className={styles.screen} aria-labelledby="contacts-title">
      <header className={styles.header}>
        <div>
          <h1 id="contacts-title">Contactos</h1>
          <p className={styles.count}>{countLabel}</p>
        </div>
        <search>
          <ContactSearchField
            ref={searchInputRef}
            query={searchQuery}
            onQueryChange={setSearchQuery}
            disabled={listError !== null || contacts === null}
          />
        </search>
      </header>

      <ContactForm
        initialValues={EMPTY_CONTACT_FORM}
        submit={(draft) => window.api.createContact(draft)}
        onSaved={handleCreated}
        submitIcon="plus"
      />

      {listError && (
        <Notice
          tone="error"
          title={LIST_ERROR_TITLE}
          detail={listError}
          action={
            <Button icon="refresh-cw" onClick={() => void reloadAll()}>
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
      {!listError && contacts && contacts.length > 0 && visibleContacts?.length === 0 && (
        <EmptyState
          icon="search"
          title={NO_SEARCH_RESULTS_TITLE}
          description={NO_SEARCH_RESULTS_DESCRIPTION}
          action={<Button onClick={clearSearch}>{CLEAR_SEARCH_LABEL}</Button>}
        />
      )}
      {!listError && contacts && contacts.length > 0 && followUpsLoad.status === 'failed' && (
        <Notice
          tone="warning"
          title={FOLLOW_UPS_ERROR_TITLE}
          detail={followUpsLoad.message}
          action={
            <Button icon="refresh-cw" onClick={() => void reloadFollowUps()}>
              Reintentar
            </Button>
          }
        />
      )}
      {!listError && visibleContacts && visibleContacts.length > 0 && (
        <Table label="Contactos" headers={['Contacto', 'Etapa', NEXT_FOLLOW_UP_COLUMN_TITLE]}>
          {visibleContacts.map((contact) => (
            <tr key={contact.id}>
              <td>
                <div className={styles.person}>
                  <span className={styles.initial} aria-hidden="true">
                    {initialOf(contact.name)}
                  </span>
                  <div>
                    <button
                      ref={contact.id === lastOpenedId ? lastOpenedButtonRef : undefined}
                      type="button"
                      className={styles.name}
                      onClick={() => openDetail(contact.id)}
                    >
                      {contact.name}
                    </button>
                    {contact.phone && (
                      <span className={styles.phone}>{formatPhone(contact.phone)}</span>
                    )}
                  </div>
                </div>
              </td>
              <td>
                <Tag tone={stageTone(contact.stage)}>{stageLabel(contact.stage)}</Tag>
              </td>
              <td className={styles.followUp}>
                <NextFollowUp
                  load={followUpsLoad}
                  followUp={followUpOfContact.get(contact.id) ?? null}
                />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
