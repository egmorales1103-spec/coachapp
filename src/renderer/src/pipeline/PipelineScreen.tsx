import type { DragEvent } from 'react';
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
import {
  LOSE_CONFIRM_LABEL,
  loseConfirmationText,
  STAGE_CHANGE_UNEXPECTED_MESSAGE,
  stageActionsFor,
  stageChangeFailure,
  stageMovedMessage,
} from '../contacts/stage-view';
import { NextFollowUp } from '../follow-ups/NextFollowUp';
import { FOLLOW_UPS_ERROR_TITLE } from '../follow-ups/next-follow-up-view';
import { useContactsWithFollowUps } from '../follow-ups/use-contacts-with-follow-ups';
import styles from './PipelineScreen.module.css';
import {
  BACK_TO_PIPELINE_LABEL,
  buildPipeline,
  dropOutcome,
  dropTargetDescription,
  dropTargetKindFor,
  GO_TO_CONTACTS_LABEL,
  isCollapsedByDefault,
  MOVE_TO_MENU_LABEL,
  PIPELINE_ERROR_TITLE,
  PIPELINE_TITLE,
  type PipelineCard,
  toggleStageLabel,
} from './pipeline-view';

type PipelineView = { view: 'board' } | { view: 'detail'; id: number };

type FocusRequest = { contactId: number; afterLoadCount: number };

type DragState = { contactId: number; name: string; from: ContactStage };

type PendingLose = { contactId: number; name: string };

type MoveFeedback =
  | { status: 'idle' }
  | { status: 'moved'; message: string }
  | { status: 'failed'; message: string };

type PipelineScreenProps = { onGoToContacts: () => void; onGoToPlans: () => void };

export function PipelineScreen({ onGoToContacts, onGoToPlans }: PipelineScreenProps) {
  const { contactsLoad, followUpsLoad, appliedLoadCount, reloadAll, reloadFollowUps } =
    useContactsWithFollowUps();
  const [screen, setScreen] = useState<PipelineView>({ view: 'board' });
  const [expandedStages, setExpandedStages] = useState<ReadonlySet<ContactStage>>(new Set());
  const [drag, setDrag] = useState<DragState | null>(null);
  const [pendingLose, setPendingLose] = useState<PendingLose | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<MoveFeedback>({ status: 'idle' });
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cardButtons = useRef(new Map<number, HTMLButtonElement>());
  const focusRequest = useRef<FocusRequest | null>(null);
  const movingIdsRef = useRef(new Set<number>());
  const cancelLoseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const request = focusRequest.current;
    if (screen.view !== 'board' || request === null) return;
    if (appliedLoadCount <= request.afterLoadCount) return;
    focusRequest.current = null;
    (cardButtons.current.get(request.contactId) ?? titleRef.current)?.focus();
  }, [screen, appliedLoadCount]);

  useEffect(() => {
    if (pendingLose) cancelLoseRef.current?.focus();
  }, [pendingLose]);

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

  async function moveTo(contactId: number, stage: ContactStage) {
    if (movingIdsRef.current.has(contactId)) return;
    movingIdsRef.current.add(contactId);
    setMoveFeedback({ status: 'idle' });
    try {
      const result = await window.api.changeContactStage({ id: contactId, stage });
      if (result.ok) {
        setPendingLose(null);
        setMoveFeedback({ status: 'moved', message: stageMovedMessage(result.value.stage) });
        focusRequest.current = { contactId, afterLoadCount: appliedLoadCount };
        void reloadAll();
        return;
      }
      const failure = stageChangeFailure(result.errors);
      if (failure.contactIsGone) {
        void reloadAll();
        return;
      }
      setMoveFeedback({ status: 'failed', message: failure.message });
    } catch {
      setMoveFeedback({ status: 'failed', message: STAGE_CHANGE_UNEXPECTED_MESSAGE });
    } finally {
      movingIdsRef.current.delete(contactId);
    }
  }

  function requestMove(contactId: number, name: string, from: ContactStage, to: ContactStage) {
    const outcome = dropOutcome(from, to);
    if (outcome.kind === 'noop') return;
    if (outcome.kind === 'confirm-lose') {
      setMoveFeedback({ status: 'idle' });
      setPendingLose({ contactId, name });
      return;
    }
    void moveTo(contactId, to);
  }

  function handleDragStart(event: DragEvent<HTMLButtonElement>, card: PipelineCard) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(card.contact.id));
    setDrag({ contactId: card.contact.id, name: card.contact.name, from: card.contact.stage });
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (drag) event.preventDefault();
  }

  function handleDrop(event: DragEvent<HTMLElement>, to: ContactStage) {
    event.preventDefault();
    if (!drag) return;
    const { contactId, name, from } = drag;
    setDrag(null);
    requestMove(contactId, name, from, to);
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

          {pendingLose && (
            <Notice
              tone="warning"
              title={loseConfirmationText(pendingLose.name)}
              action={
                <div className={styles.feedbackActions}>
                  <Button
                    variant="danger"
                    onClick={() => void moveTo(pendingLose.contactId, 'perdido')}
                  >
                    {LOSE_CONFIRM_LABEL}
                  </Button>
                  <Button ref={cancelLoseRef} onClick={() => setPendingLose(null)}>
                    Cancelar
                  </Button>
                </div>
              }
            />
          )}

          {moveFeedback.status === 'moved' && (
            <Notice tone="success" title={moveFeedback.message} />
          )}
          {moveFeedback.status === 'failed' && <Notice tone="error" title={moveFeedback.message} />}

          <div className={styles.board}>
            {columns.map(({ stage, cards }) => {
              const isCollapsible = isCollapsedByDefault(stage);
              const isExpanded = !isCollapsible || expandedStages.has(stage);
              const titleId = `pipeline-stage-${stage}`;
              const cardListId = `pipeline-cards-${stage}`;
              const dropKind = drag ? dropTargetKindFor(drag.from, stage) : null;
              const columnClassName = [
                styles.column,
                !isExpanded && styles.collapsed,
                dropKind === 'target' && styles.dropTarget,
                dropKind === 'invalid' && styles.dropInvalid,
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <section
                  key={stage}
                  className={columnClassName}
                  aria-labelledby={titleId}
                  title={drag ? dropTargetDescription(drag.from, stage) : undefined}
                  onDragOver={handleDragOver}
                  onDrop={(event) => handleDrop(event, stage)}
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
                      cards.map((card) => {
                        const actions = stageActionsFor(card.contact.stage);
                        return (
                          <li key={card.contact.id} className={styles.cardRow}>
                            <button
                              ref={(button) => registerCard(card.contact.id, button)}
                              type="button"
                              draggable
                              className={styles.card}
                              onClick={() => setScreen({ view: 'detail', id: card.contact.id })}
                              onDragStart={(event) => handleDragStart(event, card)}
                              onDragEnd={() => setDrag(null)}
                            >
                              <span className={styles.cardName}>{card.contact.name}</span>
                              <span className={styles.muted}>
                                <NextFollowUp load={followUpsLoad} followUp={card.followUp} />
                              </span>
                            </button>
                            {actions.length > 0 && (
                              <details className={styles.moveMenu}>
                                <summary>{MOVE_TO_MENU_LABEL}</summary>
                                <ul className={styles.moveMenuList}>
                                  {actions.map((action) => (
                                    <li key={action.to}>
                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          event.currentTarget
                                            .closest('details')
                                            ?.removeAttribute('open');
                                          requestMove(
                                            card.contact.id,
                                            card.contact.name,
                                            card.contact.stage,
                                            action.to,
                                          );
                                        }}
                                      >
                                        {action.label}
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </li>
                        );
                      })}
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
