import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import type { IconName } from '../assets/icons/lucide-icons';
import styles from './Button.module.css';
import { Icon } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'> & {
  ref?: Ref<HTMLButtonElement>;
  type?: 'button' | 'submit';
  variant?: ButtonVariant;
  icon?: IconName;
  isLoading?: boolean;
  loadingLabel?: string;
  children: ReactNode;
};

export function Button({
  type = 'button',
  variant = 'secondary',
  icon,
  isLoading = false,
  loadingLabel,
  disabled,
  children,
  ...buttonProps
}: ButtonProps) {
  const leadingIcon = isLoading ? 'loader-circle' : icon;

  return (
    <button
      {...buttonProps}
      type={type === 'submit' ? 'submit' : 'button'}
      className={`${styles.button} ${styles[variant]}`}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
    >
      {leadingIcon && (
        <Icon name={leadingIcon} className={isLoading ? styles.spinner : undefined} />
      )}
      {isLoading && loadingLabel ? loadingLabel : children}
    </button>
  );
}
