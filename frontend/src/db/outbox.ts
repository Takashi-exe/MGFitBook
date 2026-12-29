import { db, type OutboxEntry, type SyncEntity } from './db';

export function outboxId(entity: SyncEntity, recordId: string): string {
  return `${entity}:${recordId}`;
}

/**
 * Queue a record as changed. One row per record: a second edit of the same
 * record replaces the row with the newer version timestamp.
 */
export async function enqueueChange(
  entity: SyncEntity,
  recordId: string,
  updatedAt: string,
): Promise<void> {
  const entry: OutboxEntry = {
    id: outboxId(entity, recordId),
    entity,
    record_id: recordId,
    updated_at: updatedAt,
  };
  await db.outbox.put(entry);
}

/** Queue many records in one call (used after initial upload/backup import). */
export async function enqueueChanges(
  entries: Array<{ entity: SyncEntity; record_id: string; updated_at: string }>,
): Promise<void> {
  if (entries.length === 0) return;
  await db.outbox.bulkPut(
    entries.map((entry) => ({
      id: outboxId(entry.entity, entry.record_id),
      entity: entry.entity,
      record_id: entry.record_id,
      updated_at: entry.updated_at,
    })),
  );
}

/** Every pending change, oldest first. */
export async function listOutbox(): Promise<OutboxEntry[]> {
  const entries = await db.outbox.toArray();
  return entries.sort(
    (a, b) =>
      a.updated_at.localeCompare(b.updated_at) ||
      a.entity.localeCompare(b.entity) ||
      a.record_id.localeCompare(b.record_id),
  );
}

export async function countOutbox(): Promise<number> {
  return db.outbox.count();
}

/**
 * Remove entries that were successfully pushed. A row is only deleted when
 * its stored updated_at is not newer than what was sent, so an edit made
 * while the request was in flight stays queued for the next push.
 */
export async function clearPushed(
  sent: Array<{ id: string; updated_at: string }>,
): Promise<void> {
  if (sent.length === 0) return;
  await db.transaction('rw', db.outbox, async () => {
    const current = await db.outbox.bulkGet(sent.map((entry) => entry.id));
    const toDelete: string[] = [];
    current.forEach((entry, index) => {
      if (entry && entry.updated_at <= sent[index].updated_at) {
        toDelete.push(entry.id);
      }
    });
    if (toDelete.length > 0) await db.outbox.bulkDelete(toDelete);
  });
}
