import { useId, useState } from 'react';
import styles from './viewer.module.css';

const LICENSE_ADDRESS = 'creativecommons.org/licenses/by/4.0';

export function Credits() {
  const [isOpen, setIsOpen] = useState(false);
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
      <p id={id} className={styles.creditsText} hidden={!isOpen}>
        BodyParts3D, Copyright© The Database Center for Life Science, licensed under CC BY 4.0 (
        {LICENSE_ADDRESS}). Modelo modificado: se simplificó, separó, coloreó, neutralizó y preparó
        para animación.
      </p>
    </div>
  );
}
