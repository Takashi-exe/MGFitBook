import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { getAllMeta } from '../db/syncMeta';
import { syncNow } from './engine';
import { useIsSyncing, useOnline } from './stores';

export interface SyncStatus {
  loaded: boolean;
  signedIn: boolean;
  username: string | null;
  needsSignIn: boolean;
  online: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  syncing: boolean;
  /** Run a sync now (button). Safe to call repeatedly. */
  syncNow: () => Promise<void>;
}

/** Live view of sync state for Settings and the Sync page. */
export function useSyncStatus(): SyncStatus {
  const meta = useLiveQuery(() => getAllMeta(), []);
  const pendingCount = useLiveQuery(() => db.outbox.count(), []);
  const online = useOnline();
  const syncing = useIsSyncing();

  return useMemo(
    () => ({
      loaded: meta !== undefined && pendingCount !== undefined,
      signedIn: Boolean(meta?.token),
      username: meta?.username ?? null,
      needsSignIn: meta?.needs_sign_in === '1',
      online,
      pendingCount: pendingCount ?? 0,
      lastSyncedAt: meta?.last_synced_at ?? null,
      lastError: meta?.last_error ?? null,
      syncing,
      syncNow: async () => {
        await syncNow();
      },
    }),
    [meta, pendingCount, online, syncing],
  );
}
