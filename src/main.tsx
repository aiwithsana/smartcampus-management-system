import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FirebaseProvider } from './context/FirebaseContext.tsx';
import './index.css';

if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
  registerSW({ immediate: true });
}

// Google Maps Platform Demo Key (100 req/day) client-side quota listeners
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <FirebaseProvider>
      <App />
    </FirebaseProvider>
  </ErrorBoundary>
);

if (typeof document !== 'undefined') {
  const splash = document.getElementById('apk-startup-splash');
  if (splash) {
    window.setTimeout(() => {
      splash.style.opacity = '0';
      splash.style.visibility = 'hidden';
      window.setTimeout(() => {
        splash.remove();
      }, 360);
    }, 550);
  }
}
