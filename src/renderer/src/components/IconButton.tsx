import type { ButtonHTMLAttributes, Ref } from 'react';
import type { IconName } from '../assets/icons/lucide-icons';
import { Icon } from './Icon';
import styles from './IconButton.module.css';

type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'type' | 'aria-label' | 'title' | 'children'
> & {
  icon: IconName;
  label: string;
  isBusy?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

export function IconButton({ icon, label, isBusy = false, disabled, ...props }: IconButtonProps) {
  return (
    <button
      {...props}
      type="button"
      className={styles.iconButton}
      aria-label={label}
      title={label}
      aria-busy={isBusy || undefined}
      disabled={disabled || isBusy}
    >
      <Icon name={icon} className={isBusy ? styles.spinning : undefined} />
    </button>
  );
}
