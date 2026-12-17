import { localToday } from '../clock';
import { logError } from '../error-log/error-log';
import type { ChargeGenerationReport } from './generate';

export const DAY_CHECK_INTERVAL_MS = 60_000;

export interface DayWatcherOptions {
  initialReport: ChargeGenerationReport;
  generate: () => ChargeGenerationReport;
  onReport: (report: ChargeGenerationReport) => void;
  today?: () => string;
  intervalMs?: number;
}

export interface DayWatcher {
  check: () => void;
  stop: () => void;
}

const settledDayOf = (report: ChargeGenerationReport): string | null =>
  report.outcome === 'failed' ? null : report.today;

export function createDayWatcher({
  initialReport,
  generate,
  onReport,
  today = localToday,
  intervalMs = DAY_CHECK_INTERVAL_MS,
}: DayWatcherOptions): DayWatcher {
  let settledDay = settledDayOf(initialReport);
  let isStopped = false;

  function isDaySettled(): boolean {
    if (settledDay === null) return false;
    try {
      return today() === settledDay;
    } catch {
      return false;
    }
  }

  function check(): void {
    if (isStopped || isDaySettled()) return;
    const report = generate();
    settledDay = settledDayOf(report);
    notify(report);
  }

  function notify(report: ChargeGenerationReport): void {
    try {
      onReport(report);
    } catch (error) {
      logError('day-watcher', 'report-notice-failed', error);
    }
  }

  const timer = setInterval(check, intervalMs);

  function stop(): void {
    isStopped = true;
    clearInterval(timer);
  }

  return { check, stop };
}
