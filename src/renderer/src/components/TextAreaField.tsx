import { type Ref, type TextareaHTMLAttributes, useId } from 'react';
import { describedByFor, errorIdFor, hintIdFor } from './field-description';
import { Icon } from './Icon';
import areaStyles from './TextAreaField.module.css';
import styles from './TextField.module.css';
import { tidyTypedText } from './tidy-typed-text';

type TextAreaFieldProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'id' | 'className' | 'aria-describedby' | 'aria-invalid'
> & {
  label: string;
  hint?: string;
  error?: string | null;
  maxCharacters?: number;
  ref?: Ref<HTMLTextAreaElement>;
};

export function TextAreaField({
  label,
  hint,
  error,
  maxCharacters,
  onChange,
  ref,
  ...areaProps
}: TextAreaFieldProps) {
  const fieldId = useId();

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      <textarea
        {...areaProps}
        ref={ref}
        id={fieldId}
        onChange={(event) => {
          tidyTypedText(event, maxCharacters);
          onChange?.(event);
        }}
        className={`${styles.input} ${areaStyles.area}`}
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
