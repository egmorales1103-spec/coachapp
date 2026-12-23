import { type InputHTMLAttributes, type Ref, useId } from 'react';
import { describedByFor, errorIdFor, hintIdFor } from './field-description';
import { Icon } from './Icon';
import styles from './TextField.module.css';
import { tidyTypedText } from './tidy-typed-text';

type TextFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'className' | 'aria-describedby' | 'aria-invalid'
> & {
  label: string;
  hint?: string;
  error?: string | null;
  maxCharacters?: number;
  ref?: Ref<HTMLInputElement>;
};

export function TextField({
  label,
  hint,
  error,
  ref,
  type = 'text',
  maxCharacters,
  onChange,
  ...inputProps
}: TextFieldProps) {
  const fieldId = useId();

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      <input
        {...inputProps}
        ref={ref}
        id={fieldId}
        type={type}
        onChange={(event) => {
          if (type === 'text') tidyTypedText(event, maxCharacters);
          onChange?.(event);
        }}
        className={styles.input}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedByFor(fieldId, { hint, error })}
      />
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
