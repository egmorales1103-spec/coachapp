import { logError } from './error-log';

export function watchProcessErrors(closeAfterFailure: () => void): void {
  process.on('uncaughtException', (error) => {
    logError('uncaught', 'uncaught-exception', error);
    closeAfterFailure();
  });
  process.on('unhandledRejection', (reason) => {
    logError('uncaught', 'unhandled-rejection', reason);
  });
}
