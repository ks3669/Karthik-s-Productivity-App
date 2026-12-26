import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles/index.css';
import { App } from './App';
import { keepUpToDate } from './app/newVersion';
import { replaceOldEngine } from './core/ml/engineCache';

keepUpToDate(registerSW);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Wait until the page has settled. Safari has no requestIdleCallback.
window.setTimeout(() => void replaceOldEngine(), 5000);
