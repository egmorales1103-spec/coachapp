import { type Ref, type SelectHTMLAttributes, useId } from 'react';
import { describedByFor, errorIdFor, hintIdFor } from './field-description';
import { Icon } from './Icon';
import styles from './TextField.module.css';

export type SelectOption = {
  value: string;
  label: string;
};

type SelectFieldProps = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'id' | 'className' | 'aria-describedby' | 'aria-invalid' | 'children' | 'multiple'
> & {
  label: string;
  options: readonly SelectOption[];
  hint?: string;
  error?: string | null;
  ref?: Ref<HTMLSelectElement>;
};

export function SelectField({
  label,
  options,
  hint,
  error,
  ref,
  ...selectProps
}: SelectFieldProps) {
  const fieldId = useId();

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      <select
        {...selectProps}
        ref={ref}
        id={fieldId}
        className={styles.input}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedByFor(fieldId, { hint, error })}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={errorIdFor(fieldId)} role="alert" className={styles.error}>
          <Icon name="circle-alert" size={14} />
          {error}
        </p>
      ) : (
        hint && (
          <p id={hintIdFor(fieldId)} className={styles.hint}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}
