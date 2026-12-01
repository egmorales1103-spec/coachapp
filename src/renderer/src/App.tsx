import { useEffect, useState } from 'react';
import { APP_NAME } from '../../shared/app-config';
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
    <main>
      <h1>{APP_NAME}</h1>
      {isDevelopment && <small>Modo desarrollo</small>}
      <ContactsScreen />
    </main>
  );
}
