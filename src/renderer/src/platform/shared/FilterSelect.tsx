import type { FilterGroup, FilterOption } from '../routines/exercise-library-view';
import styles from './FilterSelect.module.css';

type FilterSelectProps = {
  label: string;
  value: string;
  options: readonly FilterOption[];
  groups?: readonly FilterGroup[];
  onChange: (value: string) => void;
};

const renderOption = ({ value, label }: FilterOption) => (
  <option key={value} value={value}>
    {label}
  </option>
);

export function FilterSelect({ label, value, options, groups = [], onChange }: FilterSelectProps) {
  return (
    <select
      aria-label={label}
      className={styles.select}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map(renderOption)}
      {groups.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.options.map(renderOption)}
        </optgroup>
      ))}
    </select>
  );
}
