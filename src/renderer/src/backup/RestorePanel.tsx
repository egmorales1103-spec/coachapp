import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { RestoreCandidateView } from '../../../shared/restore';
import { PASSWORD_INPUT_MAX_LENGTH } from '../../../shared/rules/password';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { TextField } from '../components/TextField';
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
  isLocked,
  isRestoreRefusal,
  isSelectable,
  kindLabel,
  latestKnownSchemaVersion,
  listFromResult,
  OPEN_COPY_LABEL,
  OPENING_COPY_LABEL,
  problemText,
  protectionTag,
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
  replaceCopy,
  restoreMessageFromErrors,
  rowActionLabel,
  SEARCH_COPY_LABEL,
  SEARCHING_COPY_LABEL,
  SECRET_REQUIRED_MESSAGE,
  SHOW_SECRET_LABEL,
  secretFieldLabel,
  shouldForgetExternalCopy,
  type UnlockOutcome,
  unlockOutcome,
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

type UnlockCopyFormProps = {
  copy: RestoreCandidateView;
  onSettled: (outcome: Exclude<UnlockOutcome, { status: 'refused' }>) => void;
  onCancel: () => void;
};

function UnlockCopyForm({ copy, onSettled, onCancel }: UnlockCopyFormProps) {
  const [isShown, setIsShown] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isOpeningRef = useRef(false);
  const isMounted = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    isMounted.current = true;
    input?.focus();
    return () => {
      isMounted.current = false;
      if (input !== null) input.value = '';
    };
  }, []);

  async function openCopy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = inputRef.current;
    if (isOpeningRef.current || input === null) return;
    input.focus();
    const secret = input.value;
    if (secret === '') {
      setError(SECRET_REQUIRED_MESSAGE);
      return;
    }
    input.value = '';
    isOpeningRef.current = true;
    setIsOpening(true);
    setError(null);
    let outcome: UnlockOutcome;
    try {
      outcome = unlockOutcome(await window.api.unlockRestoreCopy({ id: copy.id, secret }));
    } catch {
      outcome = { status: 'refused', message: BACKUP_UNREACHABLE_MESSAGE };
    }
    if (!isMounted.current) return;
    isOpeningRef.current = false;
    setIsOpening(false);
    if (outcome.status === 'refused') setError(outcome.message);
    else onSettled(outcome);
  }

  function cancelOnEscape(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onCancel();
  }

  return (
    <form
      className={styles.unlock}
      aria-label={secretFieldLabel(copy)}
      onSubmit={(event) => void openCopy(event)}
      onKeyDown={cancelOnEscape}
    >
      <TextField
        ref={inputRef}
        label={secretFieldLabel(copy)}
        type={isShown ? 'text' : 'password'}
        maxLength={PASSWORD_INPUT_MAX_LENGTH}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        readOnly={isOpening}
        error={error}
      />
      <label className={styles.show}>
        <input
          type="checkbox"
          checked={isShown}
          onChange={(event) => setIsShown(event.target.checked)}
        />
        {SHOW_SECRET_LABEL}
      </label>
      <div className={styles.actions}>
        <Button type="submit" isLoading={isOpening} loadingLabel={OPENING_COPY_LABEL}>
          {OPEN_COPY_LABEL}
        </Button>
        <Button onClick={onCancel}>{CANCEL_RESTORE_LABEL}</Button>
      </div>
    </form>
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
  const errorRef = useRef<HTMLDivElement>(null);
  const shouldFocusError = useRef(false);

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

  const lockedCopy = selected !== null && isLocked(selected) ? selected : null;
  const confirmedCopyId = selected !== null && lockedCopy === null ? selected.id : null;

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

  useEffect(() => {
    if (message === null || !shouldFocusError.current) return;
    shouldFocusError.current = false;
    errorRef.current?.focus();
  }, [message]);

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

  function settleUnlock(copyId: string, outcome: Exclude<UnlockOutcome, { status: 'refused' }>) {
    if (outcome.status === 'opened') {
      const opened = outcome.copy;
      setListLoad((current) =>
        current.status === 'loaded'
          ? { status: 'loaded', copies: replaceCopy(current.copies, opened) }
          : current,
      );
      setExternal((current) => (current?.id === opened.id ? opened : current));
      return;
    }
    setSelectedId(null);
    shouldFocusError.current = true;
    setMessage({ tone: 'error', text: outcome.message });
    setExternal((current) => (current?.id === copyId ? null : current));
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
    selected === null || lockedCopy !== null
      ? null
      : confirmationView(selected, today, latestKnownSchemaVersion(copies));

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

      {message?.tone === 'error' && (
        <div ref={errorRef} tabIndex={-1}>
          <Notice tone="error" title={message.text} />
        </div>
      )}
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
              const protection = protectionTag(copy);
              const hasReason = copy.problem !== null || protection !== null;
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
                        aria-describedby={hasReason ? reasonId : undefined}
                        disabled={isBusy || !isSelectable(copy)}
                        onClick={() => {
                          setMessage(null);
                          setSelectedId(copy.id);
                        }}
                      >
                        {RESTORE_ROW_LABEL}
                      </Button>
                      {hasReason && (
                        <span id={reasonId} className={styles.tags}>
                          {protection !== null && (
                            <Tag
                              tone={protection.tone}
                              icon={protection.tone === 'danger' ? 'circle-alert' : undefined}
                            >
                              {protection.text}
                            </Tag>
                          )}
                          {copy.problem !== null && (
                            <Tag tone="danger" icon="circle-alert">
                              {problemText(copy.problem)}
                            </Tag>
                          )}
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

      {lockedCopy !== null && (
        <UnlockCopyForm
          key={lockedCopy.id}
          copy={lockedCopy}
          onSettled={(outcome) => settleUnlock(lockedCopy.id, outcome)}
          onCancel={cancelConfirmation}
        />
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
