import { useEffect, useState } from 'react';

export default function App() {
  const [state, setState] = useState('loading');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setState(d.status === 'ok' ? 'ok' : 'error'))
      .catch(() => setState('error'));
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui', padding: 24 }}>
      <h1>Krikbuzz Live</h1>
      <p role="status">
        {state === 'loading' && 'Connecting to server…'}
        {state === 'ok' && 'Server is up ✅'}
        {state === 'error' && 'Cannot reach the server.'}
      </p>
    </main>
  );
}