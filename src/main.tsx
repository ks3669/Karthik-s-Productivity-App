import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles/themes.css';
import { App } from './App';
import { replaceOldEngine } from './core/ml/engineCache';

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Wait until the page has settled. Safari has no requestIdleCallback.
window.setTimeout(() => void replaceOldEngine(), 5000);
