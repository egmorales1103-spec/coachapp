import { useEffect, useRef, useState } from 'react';
import type { SecurityState } from '../../../shared/security';
import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import styles from './MissingKeyFileScreen.module.css';
import { SecurityLayout } from './SecurityLayout';
import {
  CHOOSE_KEY_FILE_LABEL,
  CHOOSING_KEY_FILE_LABEL,
  chooseKeyFileMessage,
  MISSING_KEY_DESCRIPTION,
  MISSING_KEY_HELP,
  MISSING_KEY_TITLE,
  UNREACHABLE_MESSAGE,
} from './security-view';

type MissingKeyFileScreenProps = {
  notice: string | null;
  onChoose: () => void;
  onStateChanged: () => Promise<SecurityState | null>;
};

export function MissingKeyFileScreen({
  notice,
  onChoose,
  onStateChanged,
}: MissingKeyFileScreenProps) {
  const [isChoosing, setIsChoosing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isChoosingRef = useRef(false);
  const shownMessage = message ?? notice;

  useEffect(() => {
    if (!isChoosing) buttonRef.current?.focus();
  }, [isChoosing]);

  async function choose() {
    if (isChoosingRef.current) return;
    isChoosingRef.current = true;
    setIsChoosing(true);
    setMessage(null);
    onChoose();
    try {
      const result = await window.api.chooseKeyFile();
      if (!result.ok) setMessage(chooseKeyFileMessage(result.errors));
      await onStateChanged();
    } catch {
      setMessage(UNREACHABLE_MESSAGE);
    }
    isChoosingRef.current = false;
    setIsChoosing(false);
  }

  return (
    <SecurityLayout
      icon="key-round"
      title={MISSING_KEY_TITLE}
      description={MISSING_KEY_DESCRIPTION}
    >
      {shownMessage && <Notice tone="error" title={shownMessage} />}
      <p className={styles.help}>{MISSING_KEY_HELP}</p>
      <Button
        ref={buttonRef}
        variant="primary"
        isLoading={isChoosing}
        loadingLabel={CHOOSING_KEY_FILE_LABEL}
        onClick={() => void choose()}
      >
        {CHOOSE_KEY_FILE_LABEL}
      </Button>
    </SecurityLayout>
  );
}
