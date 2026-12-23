import type { ReactNode } from 'react';
import type { PlanRequest } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { elapsedLabel } from '../shared/time-view';
import { pendingFirst, planRequestKey } from './client-space-view';
import styles from './PlanRequests.module.css';

type PlanRequestsProps = {
  requests: readonly PlanRequest[];
  showsClient: boolean;
  busyKey: string | null;
  onResolve: (request: PlanRequest) => void;
  secondaryAction?: (request: PlanRequest) => ReactNode;
};

export function PlanRequests({
  requests,
  showsClient,
  busyKey,
  onResolve,
  secondaryAction,
}: PlanRequestsProps) {
  const now = new Date();

  return (
    <ul className={styles.requests}>
      {pendingFirst(requests).map((request) => (
        <li key={planRequestKey(request)}>
          <div className={styles.text}>
            <span className={styles.name}>
              {showsClient ? request.contactName : `Pidió el plan ${request.planName}`}
            </span>
            <span className={styles.detail}>
              {showsClient && `Pidió el plan ${request.planName} `}
              {elapsedLabel(request.requestedAt, now)}
              {request.resolvedAt && ' · Atendido'}
            </span>
          </div>
          {request.resolvedAt === null && (
            <div className={styles.actions}>
              {secondaryAction?.(request)}
              <Button
                icon="check"
                isLoading={busyKey === planRequestKey(request)}
                onClick={() => onResolve(request)}
                aria-label={`Marcar como atendido el pedido de ${request.planName} de ${request.contactName}`}
              >
                Marcar como atendido
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
