import { useState } from 'react';
import type { UnconfirmedRemoval } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EffectList } from '../shared/EffectList';
import { usePlatform } from '../shared/PlatformProvider';
import {
  DISMISS_REMOVAL_EFFECTS,
  DISMISS_REMOVAL_LABEL,
  dismissRemovalTitle,
} from './platform-alerts-view';

type DismissRemovalProps = {
  removal: Pick<UnconfirmedRemoval, 'uid' | 'contactName'>;
  onFailure: (message: string) => void;
};

export function DismissRemoval({ removal, onFailure }: DismissRemovalProps) {
  const { dismissRemoval } = usePlatform();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  async function dismiss() {
    setIsBusy(true);
    const outcome = await dismissRemoval(removal.uid);
    setIsBusy(false);
    setIsConfirming(false);
    if (!outcome.ok) onFailure(outcome.message);
  }

  return (
    <>
      <Button onClick={() => setIsConfirming(true)}>{DISMISS_REMOVAL_LABEL}</Button>
      {isConfirming && (
        <ConfirmDialog
          title={dismissRemovalTitle(removal.contactName)}
          confirmLabel={DISMISS_REMOVAL_LABEL}
          isBusy={isBusy}
          onCancel={() => setIsConfirming(false)}
          onConfirm={() => void dismiss()}
        >
          <EffectList effects={DISMISS_REMOVAL_EFFECTS} />
        </ConfirmDialog>
      )}
    </>
  );
}
