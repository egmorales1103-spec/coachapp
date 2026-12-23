import { useId, useRef, useState } from 'react';
import { INVITATION_MAX_DEVICES } from '../../../../shared/platform/access';
import type { ClientSpaceStatus, Invitation } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Notice } from '../../components/Notice';
import { usePlatform } from '../shared/PlatformProvider';
import { deadlineLabel } from '../shared/time-view';
import {
  invitationPendingDetail,
  invitationUpload,
  readableCode,
  uploadCause,
} from './client-space-view';
import styles from './InvitationDialog.module.css';

type InvitationDialogProps = {
  invitation: Invitation;
  space: ClientSpaceStatus;
  contactName: string;
  onClose: () => void;
};

export function InvitationDialog({
  invitation,
  space,
  contactName,
  onClose,
}: InvitationDialogProps) {
  const { status } = usePlatform();
  const upload = invitationUpload(invitation, space, uploadCause(status));

  return (
    <Dialog
      title={`Invitación para ${contactName}`}
      isWide
      onClose={onClose}
      actions={<Button onClick={onClose}>Listo, ya lo copié</Button>}
    >
      {upload === 'uploaded' ? (
        <Notice tone="success" title="El código ya sirve" />
      ) : (
        <Notice
          tone="warning"
          title="El código todavía no sirve"
          detail={invitationPendingDetail(upload)}
        />
      )}
      <CopyField label="Enlace" value={invitation.link} />
      <CopyField
        label="Código, por si el enlace no abre"
        value={readableCode(invitation.code)}
        isLarge
      />
      <p>
        Guardalo ahora: por seguridad se ve una sola vez. Vence{' '}
        {deadlineLabel(invitation.expiresAt, new Date())} y sirve hasta en {INVITATION_MAX_DEVICES}{' '}
        dispositivos. Mandáselo solo a tu cliente: si generás otro código, este deja de servir.
      </p>
    </Dialog>
  );
}

type CopyFieldProps = { label: string; value: string; isLarge?: boolean };

function CopyField({ label, value, isLarge = false }: CopyFieldProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Copiado');
    } catch {
      inputRef.current?.select();
      setMessage('Presioná Ctrl+C para copiar');
    }
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.row}>
        <input
          ref={inputRef}
          id={id}
          readOnly
          className={isLarge ? styles.code : styles.link}
          value={value}
          onFocus={(event) => event.target.select()}
        />
        <Button icon="copy" onClick={() => void copy()} aria-label={`Copiar ${label}`}>
          Copiar
        </Button>
      </div>
      <p role="status" className={styles.message}>
        {message}
      </p>
    </div>
  );
}
