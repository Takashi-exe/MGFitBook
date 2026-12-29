import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { seedFields } from './db/seedFields';
import { initTheme } from './lib/theme';
import { usePwaRegistration } from './lib/pwaRegister';
import { useSyncTriggers } from './sync/triggers';
import { errorMessage } from './lib/errors';
import './styles/index.css';

initTheme();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('MG Fit Book could not find its root element.');
}
const root = createRoot(rootElement);

function StartupError({ message }: { message: string }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center bg-bg px-6 text-text">
      <h1 className="text-xl font-semibold">MG Fit Book could not open its local database</h1>
      <p className="mt-2 text-base text-muted">{message}</p>
      <p className="mt-4 text-sm text-muted">
        Make sure private browsing or storage limits are not blocking IndexedDB, then reload the
        app.
      </p>
    </div>
  );
}

async function start() {
  try {
    // Insert any missing fixed-UUID fields before the first screen reads them.
    await seedFields();
    root.render(
      <StrictMode>
        <BrowserRouter>
          <AppWithPwa />
        </BrowserRouter>
      </StrictMode>,
    );
  } catch (error) {
    console.error(error);
    root.render(
      <StartupError message={errorMessage(error, 'The local database could not be opened.')} />,
    );
  }
}

/** Registers the service worker and sync triggers once the app has rendered. */
function AppWithPwa() {
  usePwaRegistration();
  useSyncTriggers();
  return <App />;
}

void start();
