import { useEffect, useState } from 'react';
import { APP_NAME } from '../../shared/app-config';
import type { SystemStatus } from '../../shared/ipc';

// Pantalla provisional del paso cero: solo prueba que interfaz y base se comunican.
export function App() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.api
      .getSystemStatus()
      .then(setStatus)
      .catch((cause: unknown) => setError(String(cause)));
  }, []);

  return (
    <main>
      <h1>{APP_NAME}</h1>
      {error && <p role="alert">No se pudo leer la base de datos: {error}</p>}
      {status && (
        <p>
          Base de datos lista (SQLite {status.sqliteVersion})
          {status.isDevelopment && ' · modo desarrollo'}
        </p>
      )}
    </main>
  );
}
