import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import {
  getThemePreference,
  setThemePreference,
  subscribeTheme,
  type ThemePreference,
} from '../../lib/theme';
import { cx } from '../../lib/cx';
import { formatRelativeTime } from '../../lib/time';
import { useSyncStatus } from '../../sync/status';
import { Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { SegmentedControl } from '../../components/SegmentedControl';
import { hintClass } from '../../components/formStyles';
import { ChevronRightIcon } from '../../components/icons';

const THEME_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const satisfies readonly { value: ThemePreference; label: string }[];

const DATA_LINKS = [
  {
    to: '/settings/install',
    title: 'Install on your phone',
    description: 'Add to Home Screen and offline use',
  },
  {
    to: '/settings/fields',
    title: 'Measurement fields',
    description: 'Add, rename, reorder or delete fields',
  },
  {
    to: '/settings/backup',
    title: 'Backup & restore',
    description: 'Export or import all data as a JSON file',
  },
] as const;

export function SettingsPage() {
  // Reads the saved preference from localStorage and re-renders when it changes.
  const preference = useSyncExternalStore(
    subscribeTheme,
    getThemePreference,
    () => 'system' as ThemePreference,
  );

  const sync = useSyncStatus();
  const syncDescription = !sync.loaded
    ? 'Checking sync status…'
    : !sync.signedIn
      ? 'Sign in to back up and share between devices'
      : sync.needsSignIn
        ? 'Session expired — sign in again'
        : `${sync.lastSyncedAt ? `Last synced ${formatRelativeTime(sync.lastSyncedAt)}` : 'Not synced yet'} · ${sync.pendingCount} pending`;

  return (
    <Screen>
      <PageHeader backTo="/" backLabel="Back to customers" title="Settings" />

      <main className="flex-1 space-y-7 px-4 pb-safe-content pt-5">
        <section>
          <h2 className="text-lg font-semibold text-text">Appearance</h2>
          <p className={cx(hintClass, 'mb-3')}>
            System follows your phone’s light or dark setting. Your choice is saved on this
            device and works offline.
          </p>
          <SegmentedControl
            label="Theme"
            value={preference}
            options={THEME_OPTIONS}
            onChange={setThemePreference}
          />
        </section>

        <section>
          <h2 className="text-lg font-semibold text-text">Data</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-surface">
            <div>
              <Link
                to="/settings/sync"
                className="flex min-h-16 items-center gap-3 px-4 py-3 transition active:bg-bg"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-text">Sync</span>
                  <span className="mt-0.5 block text-sm text-muted">{syncDescription}</span>
                </span>
                <ChevronRightIcon className="h-5 w-5 shrink-0 text-muted" />
              </Link>
            </div>
            {DATA_LINKS.map((item) => (
              <div key={item.to} className="border-t border-border">
                <Link
                  to={item.to}
                  className="flex min-h-16 items-center gap-3 px-4 py-3 transition active:bg-bg"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-text">{item.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{item.description}</span>
                  </span>
                  <ChevronRightIcon className="h-5 w-5 shrink-0 text-muted" />
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>
    </Screen>
  );
}
