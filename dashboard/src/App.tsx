import { useEffect, useState } from 'react';
import { appHealthCheck } from './api/generated/health/health';

type Status = 'checking' | 'up' | 'down';

/** A placeholder until the command center lands: it proves the page boots and reaches /api. */
export function App() {
  const [status, setStatus] = useState<Status>('checking');
  useEffect(() => {
    appHealthCheck().then(
      () => setStatus('up'),
      () => setStatus('down'),
    );
  }, []);
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 48 }}>
      <h1>Meter</h1>
      <p>Know which customer is costing you money.</p>
      <p data-testid="api-status">API: {status}</p>
    </main>
  );
}
