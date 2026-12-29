import { useEffect } from 'react';
import { syncNow } from './engine';
import { setOnline, setSyncing } from './stores';

/**
 * iOS has no Background Sync, so trigger sync where the user actually is:
 *  - app open (first mount of this hook)
 *  - returning to the app (visibilitychange → visible)
 *  - reconnecting (online event)
 * The "Sync now" button calls syncNow() directly.
 *
 * The engine has its own single-flight lock, so overlapping triggers are safe.
 */
export function useSyncTriggers(): void {
  useEffect(() => {
    let stopped = false;

    const run = () => {
      if (stopped) return;
      setSyncing(true);
      void syncNow().finally(() => {
        if (!stopped) setSyncing(false);
      });
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    const onOnline = () => {
      setOnline(true);
      run();
    };
    const onOffline = () => setOnline(false);

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    setOnline(navigator.onLine);

    // Sync on app open. The engine no-ops when signed out or offline.
    run();

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
}
