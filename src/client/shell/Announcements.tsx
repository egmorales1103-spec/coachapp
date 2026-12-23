import { useEffect, useSyncExternalStore } from 'react';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import styles from './Announcements.module.css';
import { useClientState, useServices } from './client-context';
import { useRoute } from './route';

const VISIBLE_MS = 5_000;

export function Announcements() {
  const { store, update } = useServices();
  const { announcement, problem, phase, storageProblem, isUnsaved } = useClientState();
  const isUpdateReady = useSyncExternalStore(update.subscribe, update.isReady);
  const isTraining = useRoute().section === 'entrenar';
  const announcementId = announcement?.id;

  useEffect(() => {
    if (announcementId === undefined) return;
    const timer = setTimeout(() => store.clearAnnouncement(announcementId), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [announcementId, store]);

  const isShownByScreen = phase === 'unreachable' || phase === 'broken';
  const problems = [
    { text: storageProblem, dismiss: () => store.dismissStorageProblem() },
    { text: isShownByScreen ? null : problem, dismiss: () => store.dismissProblem() },
  ];
  return (
    <div
      className={styles.region}
      data-training={(isTraining && phase === 'ready') || undefined}
      data-tabs={phase === 'ready' || undefined}
    >
      <div role="alert">
        {problems.map(
          ({ text, dismiss }) =>
            text && (
              <div key={text} className={styles.toast}>
                <Icon name="circle-alert" className={styles.problem} />
                <p>{text}</p>
                <Button variant="quiet" onClick={dismiss}>
                  Cerrar
                </Button>
              </div>
            ),
        )}
      </div>
      <div role="status">
        {announcement && (
          <div key={announcement.id} className={styles.toast}>
            <Icon name="circle-check" className={styles.success} />
            <p>{announcement.text}</p>
          </div>
        )}
        {isUpdateReady && !isTraining && !isUnsaved && !announcement && (
          <div className={styles.toast}>
            <Icon name="refresh-cw" />
            <p>Hay una versión nueva.</p>
            <Button variant="quiet" onClick={() => update.apply()}>
              Actualizar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
