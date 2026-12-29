import { db } from './db';

/** Keys stored in sync_meta. All values are strings (JSON where needed). */
export type SyncMetaKey =
  | 'token'
  | 'username'
  | 'cursor'
  | 'last_synced_at'
  | 'last_error'
  | 'initial_upload_done'
  | 'needs_sign_in';

export async function getMeta(key: SyncMetaKey): Promise<string | undefined> {
  const row = await db.sync_meta.get(key);
  return row?.value;
}

export async function setMeta(key: SyncMetaKey, value: string): Promise<void> {
  await db.sync_meta.put({ key, value });
}

export async function deleteMeta(key: SyncMetaKey): Promise<void> {
  await db.sync_meta.delete(key);
}

export async function getAllMeta(): Promise<Partial<Record<SyncMetaKey, string>>> {
  const rows = await db.sync_meta.toArray();
  const result: Partial<Record<SyncMetaKey, string>> = {};
  for (const row of rows) {
    result[row.key as SyncMetaKey] = row.value;
  }
  return result;
}
