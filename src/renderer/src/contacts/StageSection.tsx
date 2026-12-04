import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact, ContactStage } from '../../../shared/contact';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Tag } from '../components/Tag';
import { ConversionForm } from '../memberships/ConversionForm';
import {
  CONVERT_TO_CLIENT_LABEL,
  CONVERTED_MESSAGE,
  canStartConversion,
} from '../memberships/conversion-view';
import { stageLabel, stageTone } from './contacts-view';
import styles from './StageSection.module.css';
import {
  LOSE_CONFIRM_LABEL,
  loseConfirmationText,
  STAGE_CHANGE_UNEXPECTED_MESSAGE,
  STAGE_CHANGING_LABEL,
  STAGE_SECTION_TITLE,
  stageActionsFor,
  stageChangeFailure,
  stageMovedMessage,
  stageSectionHint,
} from './stage-view';

type StageSectionProps = {
  contact: Contact;
  onChanged: (contact: Contact) => void;
  onReload: () => void;
  onRefresh: () => void;
  onGoToPlans: () => void;
};

type StageFeedback =
  | { status: 'idle' }
  | { status: 'moved'; message: string }
  | { status: 'failed'; message: string }
  | { status: 'conversion-failed'; message: string };

export function StageSection({
  contact,
  onChanged,
  onReload,
  onRefresh,
  onGoToPlans,
}: StageSectionProps) {
  const [movingTo, setMovingTo] = useState<ContactStage | null>(null);
  const [isConfirmingLoss, setIsConfirmingLoss] = useState(false);
  const [feedback, setFeedback] = useState<StageFeedback>({ status: 'idle' });
  const isMovingRef = useRef(false);
  const cancelLossRef = useRef<HTMLButtonElement>(null);
  const [isConverting, setIsConverting] = useState(false);
  const convertButtonRef = useRef<HTMLButtonElement>(null);
  const isReturningFocusToConvertRef = useRef(false);

  useEffect(() => {
    if (isConfirmingLoss) cancelLossRef.current?.focus();
  }, [isConfirmingLoss]);

  useEffect(() => {
    if (isConverting || !isReturningFocusToConvertRef.current) return;
    isReturningFocusToConvertRef.current = false;
    convertButtonRef.current?.focus();
  }, [isConverting]);

  async function moveTo(stage: ContactStage) {
    if (isMovingRef.current) return;
    isMovingRef.current = true;
    setMovingTo(stage);
    setFeedback({ status: 'idle' });
    try {
      const result = await window.api.changeContactStage({ id: contact.id, stage });
      if (result.ok) {
        setIsConfirmingLoss(false);
        setFeedback({ status: 'moved', message: stageMovedMessage(result.value.stage) });
        onChanged(result.value);
        return;
      }
      const failure = stageChangeFailure(result.errors);
      if (failure.contactIsGone) {
        onReload();
        return;
      }
      setFeedback({ status: 'failed', message: failure.message });
    } catch {
      setFeedback({ status: 'failed', message: STAGE_CHANGE_UNEXPECTED_MESSAGE });
    } finally {
      isMovingRef.current = false;
      setMovingTo(null);
    }
  }

  function openConversion() {
    setFeedback({ status: 'idle' });
    setIsConfirmingLoss(false);
    setIsConverting(true);
  }

  function cancelConversion() {
    isReturningFocusToConvertRef.current = true;
    setIsConverting(false);
  }

  function finishConversion(converted: Contact) {
    setIsConverting(false);
    setFeedback({ status: 'moved', message: CONVERTED_MESSAGE });
    onChanged(converted);
  }

  const showStaleConversion = useCallback(
    (message: string) => {
      setIsConverting(false);
      setFeedback({ status: 'conversion-failed', message });
      onRefresh();
    },
    [onRefresh],
  );

  const actions = stageActionsFor(contact.stage);
  const canConvert = canStartConversion(contact.stage);
  const hint = stageSectionHint(contact.stage);
  const isMoving = movingTo !== null;

  return (
    <section className={styles.section} aria-labelledby="contact-stage-title">
      <div className={styles.heading}>
        <h2 id="contact-stage-title">{STAGE_SECTION_TITLE}</h2>
        <Tag tone={stageTone(contact.stage)}>{stageLabel(contact.stage)}</Tag>
      </div>

      {hint && <p className={styles.hint}>{hint}</p>}

      {actions.length > 0 && !isConfirmingLoss && !isConverting && (
        <div className={styles.actions}>
          {actions.map((action) => (
            <Button
              key={action.to}
              variant={action.kind === 'lose' ? 'danger' : 'secondary'}
              isLoading={movingTo === action.to}
              loadingLabel={STAGE_CHANGING_LABEL}
              disabled={isMoving}
              onClick={() => {
                setFeedback({ status: 'idle' });
                if (action.kind === 'lose') setIsConfirmingLoss(true);
                else void moveTo(action.to);
              }}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}

      {canConvert && !isConfirmingLoss && !isConverting && (
        <div className={styles.actions}>
          <Button
            ref={convertButtonRef}
            variant="primary"
            disabled={isMoving}
            onClick={openConversion}
          >
            {CONVERT_TO_CLIENT_LABEL}
          </Button>
        </div>
      )}

      {canConvert && isConverting && (
        <ConversionForm
          contactId={contact.id}
          onConverted={finishConversion}
          onContactStale={showStaleConversion}
          onCancel={cancelConversion}
          onGoToPlans={onGoToPlans}
        />
      )}

      {isConfirmingLoss && (
        <Notice
          tone="warning"
          title={loseConfirmationText(contact.name)}
          action={
            <div className={styles.actions}>
              <Button
                variant="danger"
                isLoading={movingTo === 'perdido'}
                loadingLabel={STAGE_CHANGING_LABEL}
                onClick={() => void moveTo('perdido')}
              >
                {LOSE_CONFIRM_LABEL}
              </Button>
              <Button
                ref={cancelLossRef}
                disabled={isMoving}
                onClick={() => setIsConfirmingLoss(false)}
              >
                Cancelar
              </Button>
            </div>
          }
        />
      )}

      {feedback.status === 'moved' && <Notice tone="success" title={feedback.message} />}
      {feedback.status === 'conversion-failed' && <Notice tone="error" title={feedback.message} />}
      {feedback.status === 'failed' && (
        <Notice
          tone="error"
          title={feedback.message}
          action={
            <Button icon="refresh-cw" onClick={onReload}>
              Reintentar
            </Button>
          }
        />
      )}
    </section>
  );
}
