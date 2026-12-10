import { useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import styles from './MembershipsSection.module.css';
import {
  FORMER_CLIENT_DONE_MESSAGE,
  FORMER_CLIENT_LABEL,
  FORMER_CLIENT_UNEXPECTED_MESSAGE,
  NO_ACTIVE_MEMBERSHIP_HINT,
} from './membership-closing-view';

type FormerClientActionProps = {
  contactId: number;
  isAvailable: boolean;
  onMoved: (contact: Contact) => void;
  onRejected: () => void;
};

type Feedback = { tone: 'success' | 'error'; message: string };

export function FormerClientAction({
  contactId,
  isAvailable,
  onMoved,
  onRejected,
}: FormerClientActionProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const isSavingRef = useRef(false);

  async function moveToFormerClient() {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    setFeedback(null);
    try {
      const result = await window.api.becomeFormerClient({ contactId });
      if (result.ok) {
        setFeedback({ tone: 'success', message: FORMER_CLIENT_DONE_MESSAGE });
        onMoved(result.value);
        return;
      }
      setFeedback({
        tone: 'error',
        message: result.errors[0]?.message ?? FORMER_CLIENT_UNEXPECTED_MESSAGE,
      });
      onRejected();
    } catch {
      setFeedback({ tone: 'error', message: FORMER_CLIENT_UNEXPECTED_MESSAGE });
      onRejected();
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <>
      {isAvailable && (
        <div className={styles.actions}>
          <p className={styles.muted}>{NO_ACTIVE_MEMBERSHIP_HINT}</p>
          <Button
            isLoading={isSaving}
            loadingLabel="Guardando…"
            onClick={() => void moveToFormerClient()}
          >
            {FORMER_CLIENT_LABEL}
          </Button>
        </div>
      )}
      {feedback !== null && <Notice tone={feedback.tone} title={feedback.message} />}
    </>
  );
}
