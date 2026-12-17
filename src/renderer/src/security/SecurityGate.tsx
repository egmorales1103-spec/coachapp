import { useCallback, useEffect, useRef, useState } from 'react';
import type { SecurityState } from '../../../shared/security';
import { App } from '../App';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { CreatePasswordScreen } from './CreatePasswordScreen';
import { MissingKeyFileScreen } from './MissingKeyFileScreen';
import { RecoveryScreen } from './RecoveryScreen';
import styles from './SecurityGate.module.css';
import {
  CHOSEN_KEY_FILE_GONE_MESSAGE,
  type GateLoad,
  gateLoadFrom,
  LOADING_LABEL,
  RETRY_LABEL,
  START_FAILED_TITLE,
  STATE_TIME_LIMIT_MS,
  screenFor,
  UNREACHABLE_MESSAGE,
  withTimeLimit,
} from './security-view';
import { UnlockScreen } from './UnlockScreen';

export function SecurityGate() {
  const [load, setLoad] = useState<GateLoad>({ status: 'loading' });
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [keyFileNotice, setKeyFileNotice] = useState<string | null>(null);
  const [isRecovering, setIsRecovering] = useState(false);
  const latestRequest = useRef(0);

  const refresh = useCallback(async (): Promise<SecurityState | null> => {
    const request = ++latestRequest.current;
    let next: GateLoad;
    try {
      next = gateLoadFrom(await withTimeLimit(window.api.getSecurityState(), STATE_TIME_LIMIT_MS));
    } catch {
      next = { status: 'failed', message: UNREACHABLE_MESSAGE };
    }
    if (request === latestRequest.current) setLoad(next);
    return next.status === 'loaded' ? next.state : null;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (isUnlocked) return <App />;

  if (load.status === 'loading') {
    return (
      <p role="status" className={styles.loading}>
        {LOADING_LABEL}
      </p>
    );
  }

  if (load.status === 'failed') {
    return (
      <main className={styles.failed}>
        <Notice
          tone="error"
          title={START_FAILED_TITLE}
          detail={load.message}
          action={
            <Button
              icon="refresh-cw"
              onClick={() => {
                setLoad({ status: 'loading' });
                void refresh();
              }}
            >
              {RETRY_LABEL}
            </Button>
          }
        />
      </main>
    );
  }

  const screen = screenFor(load.state.status);

  if (screen === 'app') return <App />;

  function showRecovery(isShown: boolean) {
    void refresh().then(() => setIsRecovering(isShown));
  }

  function returnToKeyFileSearch() {
    setIsRecovering(false);
    setKeyFileNotice(CHOSEN_KEY_FILE_GONE_MESSAGE);
    void refresh();
  }

  if (screen === 'unlock' && isRecovering) {
    return (
      <RecoveryScreen
        initialWaitSeconds={load.state.waitSeconds}
        onUnlocked={() => setIsUnlocked(true)}
        onStateChanged={refresh}
        onKeyFileGone={returnToKeyFileSearch}
        onBack={() => showRecovery(false)}
      />
    );
  }

  if (screen === 'unlock') {
    return (
      <UnlockScreen
        initialWaitSeconds={load.state.waitSeconds}
        onUnlocked={() => setIsUnlocked(true)}
        onStateChanged={refresh}
        onKeyFileGone={returnToKeyFileSearch}
        onForgot={() => showRecovery(true)}
      />
    );
  }

  if (screen === 'missing-key-file') {
    return (
      <MissingKeyFileScreen
        notice={keyFileNotice}
        onChoose={() => setKeyFileNotice(null)}
        onStateChanged={refresh}
      />
    );
  }

  return (
    <CreatePasswordScreen
      protectsExistingData={load.state.status === 'protect-existing'}
      onUnlocked={() => setIsUnlocked(true)}
    />
  );
}
