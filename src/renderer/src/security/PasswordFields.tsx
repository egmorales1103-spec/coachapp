import { type ComponentProps, useState } from 'react';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import styles from './PasswordFields.module.css';
import { HIDE_PASSWORD_LABEL, SHOW_PASSWORD_LABEL } from './security-view';

type PasswordFieldProps = Omit<ComponentProps<typeof TextField>, 'type'>;

export function PasswordField(fieldProps: PasswordFieldProps) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <div className={styles.row}>
      <TextField
        {...fieldProps}
        type={isVisible ? 'text' : 'password'}
        autoComplete="off"
        spellCheck={false}
      />
      <div className={styles.toggle}>
        <Button
          icon={isVisible ? 'eye-off' : 'eye'}
          onClick={() => setIsVisible((visible) => !visible)}
        >
          {isVisible ? HIDE_PASSWORD_LABEL : SHOW_PASSWORD_LABEL}
        </Button>
      </div>
    </div>
  );
}
