import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import styles from './UndoBar.module.css';

type UndoBarProps = { message: string | null; onUndo: () => void; onDismiss: () => void };

export function UndoBar({ message, onUndo, onDismiss }: UndoBarProps) {
  return (
    <div role="status" className={styles.region}>
      {message && (
        <div className={styles.bar}>
          <span>{message}</span>
          <Button icon="undo-2" onClick={onUndo}>
            Deshacer
          </Button>
          <IconButton icon="x" label="Cerrar aviso" onClick={onDismiss} />
        </div>
      )}
    </div>
  );
}
