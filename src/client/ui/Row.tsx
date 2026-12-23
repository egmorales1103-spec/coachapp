import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './Row.module.css';

interface RowContentProps {
  icon?: IconName;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
}

function RowContent({ icon, title, detail, value }: RowContentProps) {
  return (
    <>
      {icon && (
        <span className={styles.icon}>
          <Icon name={icon} />
        </span>
      )}
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {detail && <span className={styles.detail}>{detail}</span>}
      </span>
      {value && <span className={styles.value}>{value}</span>}
    </>
  );
}

export function Row(props: RowContentProps) {
  return (
    <li className={styles.row}>
      <RowContent {...props} />
    </li>
  );
}

interface ActionRowProps extends RowContentProps {
  onSelect: () => void;
  isSelected?: boolean;
  opensDialog?: boolean;
}

export function ActionRow({ onSelect, isSelected, opensDialog, ...content }: ActionRowProps) {
  return (
    <li>
      <button
        type="button"
        className={styles.action}
        onClick={onSelect}
        aria-current={isSelected || undefined}
        aria-haspopup={opensDialog ? 'dialog' : undefined}
      >
        <RowContent {...content} />
        <Icon name="chevron-right" size={18} className={styles.chevron} />
      </button>
    </li>
  );
}

interface LinkRowProps extends RowContentProps {
  href: string;
  isSelected?: boolean;
}

export function LinkRow({ href, isSelected, ...content }: LinkRowProps) {
  return (
    <li>
      <a href={href} className={styles.action} aria-current={isSelected || undefined}>
        <RowContent {...content} />
        <Icon name="chevron-right" size={18} className={styles.chevron} />
      </a>
    </li>
  );
}
