import type { ReactNode } from 'react';
import styles from './Table.module.css';

type TableProps = {
  label: string;
  headers: string[];
  children: ReactNode;
};

export function Table({ label, headers, children }: TableProps) {
  return (
    <div className={styles.card} role="region" aria-label={label} tabIndex={0}>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
