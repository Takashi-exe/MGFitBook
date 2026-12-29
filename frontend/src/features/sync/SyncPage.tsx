import { useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import {
  clearSignIn,
  getToken,
  loginWithPassword,
  logoutOnServer,
  storeSignIn,
} from '../../sync/auth';
import { syncNow } from '../../sync/engine';
import { setSyncing } from '../../sync/stores';
import { useSyncStatus } from '../../sync/status';
import { ApiError } from '../../sync/api';
import { errorMessage } from '../../lib/errors';
import { formatDisplayDate, formatRelativeTime } from '../../lib/time';
import { Button } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { FormField } from '../../components/FormField';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { hintClass, inputClass } from '../../components/formStyles';

export function SyncPage() {
  const status = useSyncStatus();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const counts = useLiveQuery(async () => {
    const [customers, fields, sets] = await Promise.all([
      db.customers.count(),
      db.fields.count(),
      db.measurement_sets.count(),
    ]);
    return { customers, fields, sets };
  }, []);

  const lastSyncedLabel = useMemo(() => {
    if (!status.lastSyncedAt) return 'Not yet';
    return `${formatRelativeTime(status.lastSyncedAt)} (${formatDisplayDate(
      status.lastSyncedAt,
    )})`;
  }, [status.lastSyncedAt]);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signingIn) return;

    setFormError(null);
    if (username.trim() === '' || password === '') {
      setFormError('Enter your username and password.');
      return;
    }

    setSigningIn(true);
    try {
      const result = await loginWithPassword(username, password);
      await storeSignIn(result);
      setPassword('');
      setSyncMessage(null);

      // Kick off the first sync straight away; the engine is safe offline.
      setSyncing(true);
      void syncNow().finally(() => setSyncing(false));
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
      } else {
        setFormError(
          errorMessage(
            error,
            'Could not reach the server. Your data is safe on this device — try again when online.',
          ),
        );
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSyncNow() {
    if (status.syncing) return;
    setSyncMessage(null);
    setSyncing(true);
    const result = await syncNow().finally(() => setSyncing(false));
    if (result.ok) {
      setSyncMessage(`Sync complete: ${result.pushed} sent, ${result.pulled} received.`);
    } else if (result.skipped === 'offline') {
      setSyncMessage('You are offline. Changes stay on this device until you reconnect.');
    } else if (result.error) {
      setSyncMessage(result.error);
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    const token = await getToken();
    await logoutOnServer(token);
    await clearSignIn();
    setSignOutOpen(false);
    setSigningOut(false);
    setSyncMessage(null);
  }

  if (!status.loaded) {
    return (
      <Screen>
        <PageHeader
          eyebrow="Settings"
          title="Sync"
          backTo="/settings"
          backLabel="Back to settings"
        />
        <main className="flex-1 px-4 py-10">
          <p className="text-center text-base text-muted" aria-busy="true">
            Checking sync status…
          </p>
        </main>
      </Screen>
    );
  }

  if (!status.signedIn || status.needsSignIn) {
    return (
      <Screen>
        <PageHeader
          eyebrow="Settings"
          title="Sync"
          backTo="/settings"
          backLabel="Back to settings"
        />
        <main className="flex-1 space-y-5 px-4 pb-safe-content pt-5">
          {status.needsSignIn ? (
            <Notice tone="warning">
              Your session expired. Sign in again to keep syncing — nothing is lost on this
              device.
            </Notice>
          ) : null}

          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="text-lg font-semibold text-text">Sign in to sync</h2>
            <p className={hintClass}>
              Use the designer account set up on the server. MG Fit Book keeps working on this
              phone without signing in; signing in adds a safe copy on the server and syncs your
              other devices.
            </p>

            <form onSubmit={handleSignIn} noValidate className="mt-4 space-y-4">
              <FormField id="sync-username" label="Username">
                <input
                  id="sync-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (formError) setFormError(null);
                  }}
                  disabled={signingIn}
                  className={inputClass}
                />
              </FormField>
              <FormField id="sync-password" label="Password">
                <input
                  id="sync-password"
                  type="password"
                  autoComplete="current-password"
                  enterKeyHint="done"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (formError) setFormError(null);
                  }}
                  disabled={signingIn}
                  className={inputClass}
                />
              </FormField>
              {formError ? (
                <p role="alert" className="text-sm font-medium text-danger">
                  {formError}
                </p>
              ) : null}
              <Button type="submit" size="lg" fullWidth disabled={signingIn}>
                {signingIn ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </section>

          {counts ? (
            <section className="rounded-2xl border border-border bg-surface p-4">
              <h2 className="text-lg font-semibold text-text">On this device</h2>
              <p className="mt-1 text-base text-text">
                {counts.customers} {counts.customers === 1 ? 'customer' : 'customers'} ·{' '}
                {counts.fields} {counts.fields === 1 ? 'field' : 'fields'} · {counts.sets}{' '}
                {counts.sets === 1 ? 'measurement set' : 'measurement sets'}
              </p>
              <p className={hintClass}>
                After you sign in, everything already on this phone is uploaded once, then the
                server’s changes are downloaded.
              </p>
            </section>
          ) : null}
        </main>
      </Screen>
    );
  }

  return (
    <>
      <Screen>
        <PageHeader
          eyebrow="Settings"
          title="Sync"
          backTo="/settings"
          backLabel="Back to settings"
        />
        <main className="flex-1 space-y-5 px-4 pb-safe-content pt-5">
          <section className="rounded-2xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="min-w-0 break-words text-lg font-semibold text-text">
                Signed in as {status.username ?? 'designer'}
              </h2>
              <span className="shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-accent">
                {status.online ? 'Online' : 'Offline'}
              </span>
            </div>

            <dl className="mt-4 divide-y divide-border">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-base text-muted">Last synced</dt>
                <dd className="text-right text-base font-medium text-text">{lastSyncedLabel}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-base text-muted">Pending changes</dt>
                <dd className="text-base font-semibold tabular-nums text-text">
                  {status.pendingCount}
                </dd>
              </div>
            </dl>

            {status.lastError ? (
              <Notice tone="error" className="mt-3">
                {status.lastError}
              </Notice>
            ) : null}
            {!status.online ? (
              <Notice tone="info" className="mt-3">
                You are offline. Changes are saved on this phone and will sync when you are back
                online.
              </Notice>
            ) : null}
            {syncMessage ? (
              <Notice tone="success" className="mt-3">
                {syncMessage}
              </Notice>
            ) : null}

            <div className="mt-4 flex flex-col gap-2">
              <Button
                size="lg"
                fullWidth
                onClick={() => {
                  void handleSyncNow();
                }}
                disabled={status.syncing || !status.online}
              >
                {status.syncing ? 'Syncing…' : 'Sync now'}
              </Button>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => setSignOutOpen(true)}
                disabled={status.syncing}
              >
                Sign out
              </Button>
            </div>
          </section>

          <p className={hintClass}>
            Sync also runs by itself when you open the app, return to it, or reconnect. iPhone
            has no background sync, so keep the app open while a sync finishes.
          </p>
        </main>
      </Screen>

      <ConfirmDialog
        open={signOutOpen}
        title="Sign out of sync?"
        confirmLabel="Sign out"
        tone="danger"
        busy={signingOut}
        onCancel={() => {
          if (!signingOut) setSignOutOpen(false);
        }}
        onConfirm={() => {
          void handleSignOut();
        }}
      >
        Your customers and measurements stay on this phone and keep working offline. Changes
        made while signed out upload the next time you sign in.
      </ConfirmDialog>
    </>
  );
}
