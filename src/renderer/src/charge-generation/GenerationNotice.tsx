import { useEffect, useState } from 'react';
import type { GenerationReportResult } from '../../../shared/ipc';
import { fail } from '../../../shared/result';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import styles from './GenerationNotice.module.css';
import {
  CLOSE_NOTICE_LABEL,
  generationNoticeView,
  REPORT_UNREACHABLE_MESSAGE,
} from './generation-notice-view';

export function GenerationNotice() {
  const [report, setReport] = useState<GenerationReportResult | null>(null);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    let isMounted = true;
    let hasReceivedEvent = false;
    const showReport = (next: GenerationReportResult) => {
      setReport(next);
      setIsDismissed(false);
    };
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

  const view = report === null || isDismissed ? null : generationNoticeView(report);
  if (view === null) return null;

  return (
    <div className={styles.generationNotice}>
      <Notice
        tone={view.tone}
        title={view.title}
        detail={view.detail}
        action={<Button onClick={() => setIsDismissed(true)}>{CLOSE_NOTICE_LABEL}</Button>}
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
