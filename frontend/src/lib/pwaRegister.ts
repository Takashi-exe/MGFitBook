import { useEffect, useRef } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { isBusyForUpdate, requestPersistentStorage, UPDATE_IDLE_DELAY_MS } from './pwa';

/**
 * Register the service worker once after the app mounts, request persistent
 * storage, and apply downloaded updates at a safe moment. Failures never
 * block the app.
 */
export function startPwa(): void {
  void requestPersistentStorage();

  try {
    const updateServiceWorker = registerSW({
      immediate: true,
      onNeedRefresh() {
        // A new version is downloaded and waiting. Activate it once the user
        // is not typing or looking at a dialog, so the next launch — even
        // offline — is already on the new version.
        const applyWhenIdle = () => {
          if (isBusyForUpdate()) {
            window.setTimeout(applyWhenIdle, 1500);
            return;
          }
          void updateServiceWorker(true);
        };
        window.setTimeout(applyWhenIdle, UPDATE_IDLE_DELAY_MS);
      },
    });
  } catch (error) {
    // Service workers need HTTPS (or localhost). Over a plain-HTTP LAN address
    // on a phone registration fails; the app still runs online.
    if (import.meta.env.DEV) {
      console.warn('Service worker registration skipped:', error);
    }
  }
}

/**
 * React hook that starts the PWA wiring once after mount.
 * Lives here (not in pwa.ts) because this module imports the virtual
 * `virtual:pwa-register`, which only exists in Vite builds/dev.
 */
export function usePwaRegistration(): void {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startPwa();
  }, []);
}
