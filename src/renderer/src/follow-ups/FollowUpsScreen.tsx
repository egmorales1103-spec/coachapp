import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Tag } from '../components/Tag';
import { ContactDetail } from '../contacts/ContactDetail';
import { stageLabel, stageTone } from '../contacts/contacts-view';
import { OVERDUE_LABEL } from '../contacts/follow-up-view';
import { GO_TO_CONTACTS_LABEL } from '../pipeline/pipeline-view';
import styles from './FollowUpsScreen.module.css';
import {
  BACK_TO_FOLLOW_UPS_LABEL,
  EMPTY_FOLLOW_UPS_DESCRIPTION,
  EMPTY_FOLLOW_UPS_TITLE,
  FOLLOW_UPS_SCREEN_UNEXPECTED_MESSAGE,
  FOLLOW_UPS_TITLE,
  followUpsScreenState,
  pendingCountLabel,
  showsOverdueMark,
} from './follow-ups-view';
import { FOLLOW_UPS_ERROR_TITLE, nextFollowUpLabel } from './next-follow-up-view';
import { useContactsWithFollowUps } from './use-contacts-with-follow-ups';

type FollowUpsView = { view: 'list' } | { view: 'detail'; id: number };

type FocusRequest = { contactId: number; afterLoadCount: number };

type FollowUpsScreenProps = { onGoToContacts: () => void; onGoToPlans: () => void };

export function FollowUpsScreen({ onGoToContacts, onGoToPlans }: FollowUpsScreenProps) {
  const { contactsLoad, followUpsLoad, appliedLoadCount, reloadAll } = useContactsWithFollowUps(
    FOLLOW_UPS_SCREEN_UNEXPECTED_MESSAGE,
  );
  const [screen, setScreen] = useState<FollowUpsView>({ view: 'list' });
  const titleRef = useRef<HTMLHeadingElement>(null);
  const rowButtons = useRef(new Map<number, HTMLButtonElement>());
  const focusRequest = useRef<FocusRequest | null>(null);

  useEffect(() => {
    const request = focusRequest.current;
    if (screen.view !== 'list' || request === null) return;
    if (appliedLoadCount <= request.afterLoadCount) return;
    focusRequest.current = null;
    (rowButtons.current.get(request.contactId) ?? titleRef.current)?.focus();
  }, [screen, appliedLoadCount]);

  const state = useMemo(
    () => followUpsScreenState(contactsLoad, followUpsLoad),
    [contactsLoad, followUpsLoad],
  );

  function registerRow(contactId: number, button: HTMLButtonElement | null) {
    if (button) rowButtons.current.set(contactId, button);
    else rowButtons.current.delete(contactId);
  }

  function backToList(contactId: number) {
    focusRequest.current = { contactId, afterLoadCount: appliedLoadCount };
    setScreen({ view: 'list' });
    void reloadAll();
  }

  if (screen.view === 'detail') {
    const contactId = screen.id;
    return (
      <ContactDetail
        key={contactId}
        id={contactId}
        onBack={() => backToList(contactId)}
        backLabel={BACK_TO_FOLLOW_UPS_LABEL}
        onGoToPlans={onGoToPlans}
      />
    );
  }

  let countLabel = 'Cargando…';
  if (state.status === 'failed') countLabel = 'Sin datos';
  else if (state.status === 'loaded') countLabel = pendingCountLabel(state.count);

  return (
    <section className={styles.screen} aria-labelledby="follow-ups-title">
      <header>
        <h1 id="follow-ups-title" ref={titleRef} tabIndex={-1}>
          {FOLLOW_UPS_TITLE}
        </h1>
        <p className={styles.count}>{countLabel}</p>
      </header>

      {state.status === 'failed' && (
        <Notice
          tone="error"
          title={FOLLOW_UPS_ERROR_TITLE}
          detail={state.message}
          action={
            <Button icon="refresh-cw" onClick={() => void reloadAll()}>
              Reintentar
            </Button>
          }
        />
      )}

      {state.status === 'loaded' && state.count === 0 && (
        <EmptyState
          icon="calendar-check"
          title={EMPTY_FOLLOW_UPS_TITLE}
          description={EMPTY_FOLLOW_UPS_DESCRIPTION}
          action={<Button onClick={onGoToContacts}>{GO_TO_CONTACTS_LABEL}</Button>}
        />
      )}

      {state.status === 'loaded' &&
        state.groups.map((group) => {
          const titleId = `follow-ups-group-${group.id}`;
          return (
            <section key={group.id} className={styles.group} aria-labelledby={titleId}>
              <header className={styles.groupHeader}>
                <h2 id={titleId} className={styles.groupTitle}>
                  {group.title}
                </h2>
                <span className={styles.groupCount}>{group.rows.length}</span>
              </header>
              <ul className={styles.rows}>
                {group.rows.map(({ contact, followUp }) => (
                  <li key={contact.id}>
                    <button
                      ref={(button) => registerRow(contact.id, button)}
                      type="button"
                      className={styles.row}
                      onClick={() => setScreen({ view: 'detail', id: contact.id })}
                    >
                      <span className={styles.name}>{contact.name}</span>
                      <span className={styles.stage}>
                        <Tag tone={stageTone(contact.stage)}>{stageLabel(contact.stage)}</Tag>
                      </span>
                      <span className={styles.due}>
                        {nextFollowUpLabel(followUp, state.today)}
                        {showsOverdueMark(group.id, followUp) && (
                          <span className={styles.overdue}> {OVERDUE_LABEL}</span>
                        )}
                      </span>
                      <span className={styles.note} title={followUp.note}>
                        {followUp.note}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </section>
  );
}
