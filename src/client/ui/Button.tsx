import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import styles from './Button.module.css';
import { classNames } from './class-names';
import { Icon, type IconName } from './Icon';

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'> {
  ref?: Ref<HTMLButtonElement>;
  type?: 'button' | 'submit';
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  isBlock?: boolean;
  isLarge?: boolean;
  isCompact?: boolean;
  icon?: IconName;
  busyLabel?: string | null;
  children: ReactNode;
}

export function Button({
  type = 'button',
  variant = 'secondary',
  isBlock,
  isLarge,
  isCompact,
  icon,
  busyLabel,
  disabled,
  children,
  ...buttonProps
}: ButtonProps) {
  const isBusy = Boolean(busyLabel);
  const leadingIcon = isBusy ? 'loader-circle' : icon;
  return (
    <button
      {...buttonProps}
      type={type === 'submit' ? 'submit' : 'button'}
      className={classNames(
        styles.button,
        styles[variant],
        isBlock && styles.block,
        isLarge && styles.large,
        isCompact && styles.compact,
      )}
      disabled={disabled || isBusy}
      aria-busy={isBusy || undefined}
    >
      {leadingIcon && (
        <Icon name={leadingIcon} size={18} className={isBusy ? styles.spinner : undefined} />
      )}
      {busyLabel ?? children}
    </button>
  );
}

interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type' | 'children'> {
  icon: IconName;
  label: string;
  size?: number;
}

export function IconButton({ icon, label, size = 22, ...buttonProps }: IconButtonProps) {
  return (
    <button {...buttonProps} type="button" className={styles.iconButton} aria-label={label}>
      <Icon name={icon} size={size} />
    </button>
  );
}
