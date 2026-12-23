import { useState } from 'react';
import type { UnknownAccess } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EffectList } from '../shared/EffectList';
import { usePlatform } from '../shared/PlatformProvider';
import {
  UNKNOWN_ACCESS_REMOVAL_EFFECTS,
  UNKNOWN_ACCESSES_EXPLANATION,
  UNKNOWN_ACCESSES_TITLE,
  type UnknownAccessView,
  unknownAccessView,
} from '../status/platform-alerts-view';
import styles from './UnknownAccesses.module.css';

type Feedback = { tone: 'success' | 'error'; title: string };

export function UnknownAccesses({ accesses }: { accesses: readonly UnknownAccess[] }) {
  const { removeUnknownAccess } = usePlatform();
  const [selected, setSelected] = useState<UnknownAccessView | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const now = new Date();

  async function remove(access: UnknownAccessView) {
    setIsRemoving(true);
    const outcome = await removeUnknownAccess(access.uid);
    setIsRemoving(false);
    setSelected(null);
    setFeedback(
      outcome.ok
        ? { tone: 'success', title: access.removedMessage }
        : { tone: 'error', title: outcome.message },
    );
  }

  return (
    <>
      {feedback && <Notice tone={feedback.tone} title={feedback.title} />}
      {accesses.length > 0 && (
        <section className={styles.card} aria-labelledby="unknown-accesses">
          <div>
            <h2 id="unknown-accesses">{UNKNOWN_ACCESSES_TITLE}</h2>
            <p className={styles.explanation}>{UNKNOWN_ACCESSES_EXPLANATION}</p>
          </div>
          <ul className={styles.accesses}>
            {accesses.map((access) => {
              const view = unknownAccessView(access, now);
              return (
                <li key={view.uid}>
                  <div className={styles.text}>
                    <span className={styles.name}>{view.title}</span>
                    <span className={styles.detail}>{view.detail}</span>
                  </div>
                  <Button
                    variant="danger"
                    aria-label={view.removeLabel}
                    onClick={() => {
                      setFeedback(null);
                      setSelected(view);
                    }}
                  >
                    Retirar acceso
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {selected && (
        <ConfirmDialog
          title={selected.confirmTitle}
          confirmLabel="Retirar y borrar lo publicado"
          isBusy={isRemoving}
          onCancel={() => setSelected(null)}
          onConfirm={() => void remove(selected)}
        >
          <EffectList effects={UNKNOWN_ACCESS_REMOVAL_EFFECTS} />
        </ConfirmDialog>
      )}
    </>
  );
}
