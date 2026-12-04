import { useEffect, useMemo, useRef, useState } from 'react';
import type { ContactStage } from '../../../shared/rules/contact';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { ContactDetail } from '../contacts/ContactDetail';
import {
  contactCountLabel,
  EMPTY_LIST_DESCRIPTION,
  EMPTY_LIST_TITLE,
  stageLabel,
} from '../contacts/contacts-view';
import { NextFollowUp } from '../follow-ups/NextFollowUp';
import { FOLLOW_UPS_ERROR_TITLE } from '../follow-ups/next-follow-up-view';
import { useContactsWithFollowUps } from '../follow-ups/use-contacts-with-follow-ups';
import styles from './PipelineScreen.module.css';
import {
  BACK_TO_PIPELINE_LABEL,
  buildPipeline,
  GO_TO_CONTACTS_LABEL,
  isCollapsedByDefault,
  PIPELINE_ERROR_TITLE,
  PIPELINE_TITLE,
  toggleStageLabel,
} from './pipeline-view';

type PipelineView = { view: 'board' } | { view: 'detail'; id: number };

type FocusRequest = { contactId: number; afterLoadCount: number };

type PipelineScreenProps = { onGoToContacts: () => void; onGoToPlans: () => void };

export function PipelineScreen({ onGoToContacts, onGoToPlans }: PipelineScreenProps) {
  const { contactsLoad, followUpsLoad, appliedLoadCount, reloadAll, reloadFollowUps } =
    useContactsWithFollowUps();
  const [screen, setScreen] = useState<PipelineView>({ view: 'board' });
  const [expandedStages, setExpandedStages] = useState<ReadonlySet<ContactStage>>(new Set());
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cardButtons = useRef(new Map<number, HTMLButtonElement>());
  const focusRequest = useRef<FocusRequest | null>(null);

  useEffect(() => {
    const request = focusRequest.current;
    if (screen.view !== 'board' || request === null) return;
    if (appliedLoadCount <= request.afterLoadCount) return;
    focusRequest.current = null;
    (cardButtons.current.get(request.contactId) ?? titleRef.current)?.focus();
  }, [screen, appliedLoadCount]);

  const columns = useMemo(
    () =>
      contactsLoad.status === 'loaded'
        ? buildPipeline(
            contactsLoad.contacts,
            followUpsLoad.status === 'loaded' ? followUpsLoad.pending.items : [],
          )
        : null,
    [contactsLoad, followUpsLoad],
  );

  function registerCard(contactId: number, button: HTMLButtonElement | null) {
    if (button) cardButtons.current.set(contactId, button);
    else cardButtons.current.delete(contactId);
  }

  function backToBoard(contactId: number) {
    focusRequest.current = { contactId, afterLoadCount: appliedLoadCount };
    setScreen({ view: 'board' });
    void reloadAll();
  }

  function toggleStage(stage: ContactStage) {
    setExpandedStages((current) => {
      const next = new Set(current);
      if (next.has(stage)) next.delete(stage);
      else next.add(stage);
      return next;
    });
  }

  if (screen.view === 'detail') {
    const contactId = screen.id;
    return (
      <ContactDetail
        key={contactId}
        id={contactId}
        onBack={() => backToBoard(contactId)}
        backLabel={BACK_TO_PIPELINE_LABEL}
        onGoToPlans={onGoToPlans}
      />
    );
  }

  let countLabel = 'Cargando…';
  if (contactsLoad.status === 'failed') countLabel = 'Sin datos';
  else if (contactsLoad.status === 'loaded')
    countLabel = contactCountLabel(contactsLoad.contacts.length);

  return (
    <section className={styles.screen} aria-labelledby="pipeline-title">
      <header>
        <h1 id="pipeline-title" ref={titleRef} tabIndex={-1}>
          {PIPELINE_TITLE}
        </h1>
        <p className={styles.count}>{countLabel}</p>
      </header>

      {contactsLoad.status === 'failed' && (
        <Notice
          tone="error"
          title={PIPELINE_ERROR_TITLE}
          detail={contactsLoad.message}
          action={
            <Button icon="refresh-cw" onClick={() => void reloadAll()}>
              Reintentar
            </Button>
          }
        />
      )}

      {contactsLoad.status === 'loaded' && contactsLoad.contacts.length === 0 && (
        <EmptyState
          icon="user-round-plus"
          title={EMPTY_LIST_TITLE}
          description={EMPTY_LIST_DESCRIPTION}
          action={<Button onClick={onGoToContacts}>{GO_TO_CONTACTS_LABEL}</Button>}
        />
      )}

      {columns && contactsLoad.status === 'loaded' && contactsLoad.contacts.length > 0 && (
        <>
          {followUpsLoad.status === 'failed' && (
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
          <div className={styles.board}>
            {columns.map(({ stage, cards }) => {
              const isCollapsible = isCollapsedByDefault(stage);
              const isExpanded = !isCollapsible || expandedStages.has(stage);
              const titleId = `pipeline-stage-${stage}`;
              const cardListId = `pipeline-cards-${stage}`;
              return (
                <section
                  key={stage}
                  className={isExpanded ? styles.column : `${styles.column} ${styles.collapsed}`}
                  aria-labelledby={titleId}
                >
                  <header className={styles.columnHeader}>
                    <h2 id={titleId} className={styles.columnTitle}>
                      {stageLabel(stage)}
                    </h2>
                    <span className={styles.columnCount}>{cards.length}</span>
                  </header>
                  {isCollapsible && (
                    <Button
                      aria-expanded={isExpanded}
                      aria-controls={cardListId}
                      onClick={() => toggleStage(stage)}
                    >
                      {toggleStageLabel(stage, isExpanded)}
                    </Button>
                  )}
                  <ul id={cardListId} className={styles.cards} hidden={!isExpanded}>
                    {isExpanded &&
                      cards.map((card) => (
                        <li key={card.contact.id}>
                          <button
                            ref={(button) => registerCard(card.contact.id, button)}
                            type="button"
                            className={styles.card}
                            onClick={() => setScreen({ view: 'detail', id: card.contact.id })}
                          >
                            <span className={styles.cardName}>{card.contact.name}</span>
                            <span className={styles.muted}>
                              <NextFollowUp load={followUpsLoad} followUp={card.followUp} />
                            </span>
                          </button>
                        </li>
                      ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
