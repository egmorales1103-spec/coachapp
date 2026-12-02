import { useEffect, useState } from 'react';
import { APP_NAME } from '../../shared/app-config';
import styles from './App.module.css';
import { Tag } from './components/Tag';
import { ContactsScreen } from './contacts/ContactsScreen';

export function App() {
  const [isDevelopment, setIsDevelopment] = useState(false);

  useEffect(() => {
    window.api
      .getSystemStatus()
      .then((status) => setIsDevelopment(status.isDevelopment))
      .catch(() => setIsDevelopment(false));
  }, []);

  return (
    <div className={styles.app}>
      <header className={styles.brandBar}>
        <span className={styles.brand}>{APP_NAME}</span>
        {isDevelopment && <Tag>Modo desarrollo</Tag>}
      </header>
      <main className={styles.main}>
        <ContactsScreen />
      </main>
    </div>
  );
}
