import { useEffect, useState } from 'react';
import type { GenerationReportResult } from '../../../shared/ipc';
import { fail } from '../../../shared/result';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import styles from './GenerationNotice.module.css';
import {
  CLOSE_NOTICE_LABEL,
  dismissGenerationNotice,
  NO_GENERATION_NOTICE,
  REPORT_UNREACHABLE_MESSAGE,
  receiveGenerationReport,
  visibleGenerationNotice,
} from './generation-notice-view';

export function GenerationNotice() {
  const [noticeState, setNoticeState] = useState(NO_GENERATION_NOTICE);

  useEffect(() => {
    let isMounted = true;
    let hasReceivedEvent = false;
    const showReport = (next: GenerationReportResult) =>
      setNoticeState((current) => receiveGenerationReport(current, next));
    const stopListening = window.api.onGenerationReport((next) => {
      hasReceivedEvent = true;
      showReport(next);
    });
    window.api
      .getGenerationReport()
      .catch(() => fail('generation-report-unreachable', REPORT_UNREACHABLE_MESSAGE))
      .then((initial) => {
        if (isMounted && !hasReceivedEvent) showReport(initial);
      });
    return () => {
      isMounted = false;
      stopListening();
    };
  }, []);

  const view = visibleGenerationNotice(noticeState);
  if (view === null) return null;

  return (
    <div className={styles.generationNotice}>
      <Notice
        tone={view.tone}
        title={view.title}
        detail={view.detail}
        action={
          <Button onClick={() => setNoticeState(dismissGenerationNotice)}>
            {CLOSE_NOTICE_LABEL}
          </Button>
        }
      >
        {view.items.length > 0 && (
          <ul className={styles.items}>
            {view.items.map(({ membershipId, text }) => (
              <li key={membershipId}>{text}</li>
            ))}
          </ul>
        )}
      </Notice>
    </div>
  );
}
