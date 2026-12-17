import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { browserSource } from './data/browser';
import './styles/fonts.css';
import './styles/meter.css';
import './styles/app.css';
import './styles/brake.css';
import './styles/forecast.css';

// The demo: the same screens on a store in this browser. No server, no sign in.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={browserSource()} />
  </StrictMode>,
);
