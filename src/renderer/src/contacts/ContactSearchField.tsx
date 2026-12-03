import type { Ref } from 'react';
import { Icon } from '../components/Icon';
import styles from './ContactSearchField.module.css';
import { CONTACT_SEARCH_LABEL, CONTACT_SEARCH_MAX_LENGTH } from './contact-search';

type ContactSearchFieldProps = {
  query: string;
  onQueryChange: (query: string) => void;
  disabled: boolean;
  ref?: Ref<HTMLInputElement>;
};

export function ContactSearchField({
  query,
  onQueryChange,
  disabled,
  ref,
}: ContactSearchFieldProps) {
  return (
    <label className={styles.search} data-disabled={disabled ? true : undefined}>
      <Icon name="search" />
      <input
        ref={ref}
        type="search"
        className={styles.input}
        aria-label={CONTACT_SEARCH_LABEL}
        placeholder={CONTACT_SEARCH_LABEL}
        maxLength={CONTACT_SEARCH_MAX_LENGTH}
        autoComplete="off"
        spellCheck={false}
        value={query}
        disabled={disabled}
        onChange={(event) => onQueryChange(event.target.value)}
      />
    </label>
  );
}
