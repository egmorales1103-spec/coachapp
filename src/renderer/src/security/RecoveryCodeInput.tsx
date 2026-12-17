import type { ComponentProps } from 'react';
import { TextField } from '../components/TextField';

type RecoveryCodeInputProps = Omit<ComponentProps<typeof TextField>, 'type' | 'onChange'> & {
  onChange: (value: string) => void;
};

export function RecoveryCodeInput({ onChange, ...fieldProps }: RecoveryCodeInputProps) {
  return (
    <TextField
      {...fieldProps}
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
