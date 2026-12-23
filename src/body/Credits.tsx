import { useId, useRef, useState } from 'react';
import { LicensesDialog } from './LicensesDialog';
import styles from './viewer.module.css';

const LICENSE_ADDRESS = 'creativecommons.org/licenses/by/4.0';

export function Credits() {
  const [isOpen, setIsOpen] = useState(false);
  const [hasLicenses, setHasLicenses] = useState(false);
  const licensesRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  return (
    <div className={styles.credits}>
      <button
        type="button"
        className={styles.quietButton}
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => setIsOpen((wasOpen) => !wasOpen)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !isOpen) return;
          event.stopPropagation();
          setIsOpen(false);
        }}
      >
        Créditos
      </button>
      <div id={id} className={styles.creditsText} hidden={!isOpen}>
        <p>
          BodyParts3D, Copyright© The Database Center for Life Science, licensed under CC BY 4.0 (
          {LICENSE_ADDRESS}). Modelo modificado: se simplificó, separó, coloreó, neutralizó y
          preparó para animación.
        </p>
        <button
          ref={licensesRef}
          type="button"
          className={styles.quietButton}
          onClick={() => setHasLicenses(true)}
        >
          Licencias de terceros
        </button>
      </div>
      {hasLicenses && (
        <LicensesDialog
          onClose={() => {
            setHasLicenses(false);
            licensesRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
