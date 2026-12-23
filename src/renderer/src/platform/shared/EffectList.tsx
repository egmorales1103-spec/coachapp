import styles from './EffectList.module.css';

export const EffectList = ({ effects }: { effects: readonly string[] }) => (
  <ul className={styles.effects}>
    {effects.map((effect) => (
      <li key={effect}>{effect}</li>
    ))}
  </ul>
);
