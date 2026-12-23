import { BUSY_TIMEOUT_MS, isBusyError, type ServerDatabase } from './database';

const FIRST_RETRY_MS = 250;
const LONGEST_RETRY_MS = 60_000;

export interface DiskCleaner {
  clean(): Promise<void>;
  stop(): void;
}

interface CheckpointRow {
  busy: number;
}

function truncateLog(db: ServerDatabase): boolean {
  db.pragma('busy_timeout = 0');
  try {
    const [row] = db.pragma('wal_checkpoint(TRUNCATE)') as CheckpointRow[];
    return row?.busy === 0;
  } catch (error) {
    if (isBusyError(error)) return false;
    throw error;
  } finally {
    db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  }
}

export function createDiskCleaner(
  db: ServerDatabase,
  onFailure: (error: unknown) => void,
): DiskCleaner {
  let grouped: Promise<void> | null = null;
  let retry: NodeJS.Timeout | null = null;
  let retryMs = FIRST_RETRY_MS;
  let isStopped = false;

  const cancelRetry = () => {
    if (retry !== null) clearTimeout(retry);
    retry = null;
  };

  const attempt = () => {
    if (isStopped) return;
    cancelRetry();
    let isClean = false;
    try {
      isClean = truncateLog(db);
    } catch (error) {
      onFailure(error);
    }
    if (isClean) {
      retryMs = FIRST_RETRY_MS;
      return;
    }
    retry = setTimeout(attempt, retryMs);
    retry.unref();
    retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
  };

  attempt();

  return {
    clean: () => {
      grouped ??= new Promise((resolve) => {
        setImmediate(() => {
          grouped = null;
          attempt();
          resolve();
        });
      });
      return grouped;
    },
    stop: () => {
      isStopped = true;
      cancelRetry();
    },
  };
}
