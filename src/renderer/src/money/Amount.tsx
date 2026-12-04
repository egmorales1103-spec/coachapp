import type { Money } from '../../../shared/rules/money';
import styles from './Amount.module.css';
import { formatMoneyParts } from './money-format';

export function Amount({ money }: { money: Money }) {
  const { whole, cents } = formatMoneyParts(money);
  return (
    <span className={styles.amount}>
      {whole}
      {cents && <span className={styles.cents}>{cents}</span>}
    </span>
  );
}
