import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RestoreCandidateView } from '../../../shared/restore';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { BACKUP_UNREACHABLE_MESSAGE } from './backup-view';
import styles from './RestorePanel.module.css';
import {
  CANCEL_RESTORE_LABEL,
  CONFIRM_RESTORE_LABEL,
  confirmationView,
  copyDateText,
  countText,
  EMPTY_RESTORE_DESCRIPTION,
  EMPTY_RESTORE_TITLE,
  isRestoreRefusal,
  isSelectable,
  kindLabel,
  latestKnownSchemaVersion,
  listFromResult,
  problemText,
  RESTORE_INTRO,
  RESTORE_LIST_ERROR_TITLE,
  RESTORE_LIST_LOADING,
  RESTORE_RETRY_LABEL,
  RESTORE_ROW_LABEL,
  RESTORE_STALL_TIMEOUT_MS,
  RESTORE_STALLED_MESSAGE,
  RESTORE_TABLE_HEADERS,
  RESTORE_TABLE_LABEL,
  RESTORE_TITLE,
  RESTORED_LABEL,
  RESTORING_DETAIL,
  RESTORING_LABEL,
  type RestoreListLoad,
  type RestoreMessage,
  restoreMessageFromErrors,
  rowActionLabel,
  SEARCH_COPY_LABEL,
  SEARCHING_COPY_LABEL,
  shouldForgetExternalCopy,
  versionText,
  withExternalCopy,
} from './restore-view';

type RestorePhase = 'idle' | 'restoring' | 'restored';

type RestorePanelProps = { today: string };

function focusCopyButton(container: HTMLElement | null, copyId: string) {
  container?.querySelector<HTMLElement>(`[data-copy-id="${CSS.escape(copyId)}"]`)?.focus();
}

function RestoringBlocker({ phase }: { phase: Exclude<RestorePhase, 'idle'> }) {
  const blockerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    blockerRef.current?.focus();
    return () => root?.removeAttribute('inert');
  }, []);

  function keepFocusInside(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') event.preventDefault();
  }

  return createPortal(
    <div
      ref={blockerRef}
      className={styles.blocker}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="restoring-title"
      aria-describedby="restoring-detail"
      aria-busy={phase === 'restoring'}
      tabIndex={-1}
      onKeyDown={keepFocusInside}
    >
      <div className={styles.blockerCard}>
        {phase === 'restoring' && (
          <Icon name="loader-circle" size={26} className={styles.spinner} />
        )}
        <p id="restoring-title" className={styles.blockerTitle}>
          {phase === 'restoring' ? RESTORING_LABEL : RESTORED_LABEL}
        </p>
        <p id="restoring-detail" className={styles.blockerDetail}>
          {RESTORING_DETAIL}
        </p>
      </div>
    </div>,
    document.body,
  );
}

export function RestorePanel({ today }: RestorePanelProps) {
  const [listLoad, setListLoad] = useState<RestoreListLoad>({ status: 'loading' });
  const [external, setExternal] = useState<RestoreCandidateView | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [phase, setPhase] = useState<RestorePhase>('idle');
  const [isSearching, setIsSearching] = useState(false);
  const [message, setMessage] = useState<RestoreMessage | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const isMounted = useRef(false);
  const listEpoch = useRef(0);
  const isSearchingRef = useRef(false);
  const hasSearched = useRef(false);
  const isRestoringRef = useRef(false);
  const stallTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyToFocus = useRef<string | null>(null);

  const loadCopies = useCallback(async (options?: { showLoading: boolean }) => {
    const ticket = ++listEpoch.current;
    if (options?.showLoading) setListLoad({ status: 'loading' });
    let next: RestoreListLoad;
    try {
      next = listFromResult(await window.api.listRestoreCopies());
    } catch {
      next = { status: 'failed', message: BACKUP_UNREACHABLE_MESSAGE };
    }
    if (isMounted.current && ticket === listEpoch.current) setListLoad(next);
  }, []);

  useEffect(() => {
    isMounted.current = true;
    void loadCopies();
    return () => {
      isMounted.current = false;
      if (stallTimer.current !== null) clearTimeout(stallTimer.current);
    };
  }, [loadCopies]);

  const copies = listLoad.status === 'loaded' ? withExternalCopy(listLoad.copies, external) : [];
  const selected = copies.find((copy) => copy.id === selectedId && isSelectable(copy)) ?? null;

  const confirmedCopyId = selected?.id ?? null;

  useEffect(() => {
    if (confirmedCopyId !== null) cancelButtonRef.current?.focus();
  }, [confirmedCopyId]);

  useEffect(() => {
    if (selected !== null || phase !== 'idle' || copyToFocus.current === null) return;
    const copyId = copyToFocus.current;
    copyToFocus.current = null;
    focusCopyButton(containerRef.current, copyId);
  }, [selected, phase]);

  useEffect(() => {
    if (isSearching || !hasSearched.current) return;
    hasSearched.current = false;
    searchButtonRef.current?.focus();
  }, [isSearching]);

  async function searchCopy() {
    if (isSearchingRef.current || isRestoringRef.current) return;
    isSearchingRef.current = true;
    hasSearched.current = true;
    setIsSearching(true);
    setSelectedId(null);
    setMessage(null);
    try {
      const result = await window.api.chooseRestoreFile();
      if (!isMounted.current) return;
      if (result.ok) setExternal(result.value);
      else setMessage(restoreMessageFromErrors(result.errors));
    } catch {
      if (isMounted.current) setMessage({ tone: 'error', text: BACKUP_UNREACHABLE_MESSAGE });
    } finally {
      isSearchingRef.current = false;
      if (isMounted.current) setIsSearching(false);
    }
  }

  function leaveRestoring() {
    if (stallTimer.current !== null) clearTimeout(stallTimer.current);
    stallTimer.current = null;
    isRestoringRef.current = false;
    setPhase('idle');
  }

  function waitForRestart() {
    if (stallTimer.current !== null) clearTimeout(stallTimer.current);
    stallTimer.current = setTimeout(() => {
      if (!isMounted.current) return;
      leaveRestoring();
      setSelectedId(null);
      setMessage({ tone: 'error', text: RESTORE_STALLED_MESSAGE });
    }, RESTORE_STALL_TIMEOUT_MS);
  }

  async function confirmRestore() {
    if (isRestoringRef.current || selected === null) return;
    const copyId = selected.id;
    isRestoringRef.current = true;
    copyToFocus.current = copyId;
    setPhase('restoring');
    setMessage(null);
    let result: Awaited<ReturnType<typeof window.api.restoreCopy>>;
    try {
      result = await window.api.restoreCopy({ id: copyId });
    } catch {
      if (isMounted.current) waitForRestart();
      return;
    }
    if (!isMounted.current) return;
    if (result.ok) {
      setPhase('restored');
      return;
    }
    if (!isRestoreRefusal(result.errors)) {
      waitForRestart();
      return;
    }
    leaveRestoring();
    setSelectedId(null);
    setMessage(restoreMessageFromErrors(result.errors));
    if (shouldForgetExternalCopy(result.errors)) setExternal(null);
    void loadCopies();
  }

  function cancelConfirmation() {
    if (isRestoringRef.current || selected === null) return;
    copyToFocus.current = selected.id;
    setSelectedId(null);
  }

  function handleConfirmationKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    cancelConfirmation();
  }

  const isBlocked = phase !== 'idle';
  const isBusy = isBlocked || isSearching;
  const confirmation =
    selected === null ? null : confirmationView(selected, today, latestKnownSchemaVersion(copies));

  const searchButton = (
    <Button
      ref={searchButtonRef}
      icon="search"
      isLoading={isSearching}
      loadingLabel={SEARCHING_COPY_LABEL}
      disabled={isBusy}
      onClick={() => void searchCopy()}
    >
      {SEARCH_COPY_LABEL}
    </Button>
  );

  return (
    <section
      ref={containerRef}
      className={styles.panel}
      aria-labelledby="restore-title"
      aria-busy={isBlocked || undefined}
    >
      <header className={styles.header}>
        <h2 id="restore-title" className={styles.title}>
          {RESTORE_TITLE}
        </h2>
        <p className={styles.intro}>{RESTORE_INTRO}</p>
      </header>

      {message?.tone === 'error' && <Notice tone="error" title={message.text} />}
      {message?.tone === 'neutral' && (
        <p role="status" className={styles.neutral}>
          {message.text}
        </p>
      )}

      {listLoad.status === 'loading' && <p role="status">{RESTORE_LIST_LOADING}</p>}

      {listLoad.status === 'failed' && (
        <Notice
          tone="error"
          title={RESTORE_LIST_ERROR_TITLE}
          detail={listLoad.message}
          action={
            <Button icon="refresh-cw" onClick={() => void loadCopies({ showLoading: true })}>
              {RESTORE_RETRY_LABEL}
            </Button>
          }
        />
      )}

      {listLoad.status === 'loaded' && copies.length === 0 && (
        <EmptyState
          icon="hard-drive"
          title={EMPTY_RESTORE_TITLE}
          description={EMPTY_RESTORE_DESCRIPTION}
          action={searchButton}
        />
      )}

      {listLoad.status === 'loaded' && copies.length > 0 && (
        <>
          <Table label={RESTORE_TABLE_LABEL} headers={RESTORE_TABLE_HEADERS}>
            {copies.map((copy) => {
              const reasonId = `restore-reason-${copy.id}`;
              return (
                <tr key={copy.id}>
                  <td>{copyDateText(copy.date, today)}</td>
                  <td>{kindLabel(copy.kind)}</td>
                  <td>{versionText(copy.schemaVersion)}</td>
                  <td>{countText(copy.contactCount)}</td>
                  <td>{countText(copy.chargeCount)}</td>
                  <td>
                    <div className={styles.rowAction}>
                      <Button
                        data-copy-id={copy.id}
                        aria-label={rowActionLabel(copy)}
                        aria-describedby={copy.problem === null ? undefined : reasonId}
                        disabled={isBusy || !isSelectable(copy)}
                        onClick={() => {
                          setMessage(null);
                          setSelectedId(copy.id);
                        }}
                      >
                        {RESTORE_ROW_LABEL}
                      </Button>
                      {copy.problem !== null && (
                        <span id={reasonId}>
                          <Tag tone="danger" icon="circle-alert">
                            {problemText(copy.problem)}
                          </Tag>
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </Table>
          <div className={styles.actions}>{searchButton}</div>
        </>
      )}

      {selected !== null && confirmation !== null && (
        <section
          className={styles.confirmation}
          aria-labelledby="restore-confirm-title"
          onKeyDown={handleConfirmationKey}
        >
          <h3 id="restore-confirm-title" className={styles.confirmTitle}>
            {confirmation.title}
          </h3>
          <ul className={styles.confirmLines}>
            {confirmation.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className={styles.actions}>
            <Button
              variant="danger"
              icon="triangle-alert"
              disabled={isBusy}
              onClick={() => void confirmRestore()}
            >
              {CONFIRM_RESTORE_LABEL}
            </Button>
            <Button ref={cancelButtonRef} disabled={isBusy} onClick={cancelConfirmation}>
              {CANCEL_RESTORE_LABEL}
            </Button>
          </div>
        </section>
      )}

      {isBlocked && <RestoringBlocker phase={phase} />}
    </section>
  );
}
