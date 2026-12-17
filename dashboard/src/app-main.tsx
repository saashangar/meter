import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { apiSource } from './data/api';
import { session } from './lib/session';
import './styles/fonts.css';
import './styles/meter.css';
import './styles/app.css';
import './styles/brake.css';
import './styles/forecast.css';

// The self-hosted console: reads and writes through the Meter API at /api.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={apiSource(session.key)} />
  </StrictMode>,
);
