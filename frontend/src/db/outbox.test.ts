import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { countOutbox, clearPushed, enqueueChange, listOutbox, outboxId } from './outbox';
import { getMeta, setMeta, deleteMeta } from './syncMeta';
import { resetDatabase, SEED_TIME } from '../test/db';

beforeEach(async () => {
  await resetDatabase();
});

describe('outbox', () => {
  it('keeps one row per record and uses the newest timestamp', async () => {
    await enqueueChange('customers', 'c1', '2026-01-01T00:00:00.000Z');
    await enqueueChange('customers', 'c1', '2026-01-02T00:00:00.000Z');
    await enqueueChange('measurement_sets', 's1', '2026-01-01T00:00:00.000Z');

    const rows = await listOutbox();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.entity === 'customers')?.updated_at).toBe(
      '2026-01-02T00:00:00.000Z',
    );
    expect(await countOutbox()).toBe(2);
  });

  it('clearPushed removes only entries not newer than what was sent', async () => {
    await enqueueChange('customers', 'c1', '2026-01-01T00:00:00.000Z');
    await enqueueChange('customers', 'c2', '2026-01-01T00:00:00.000Z');
    // A second edit of c2 lands while the request is in flight.
    await enqueueChange('customers', 'c2', '2026-01-09T00:00:00.000Z');

    await clearPushed([
      { id: outboxId('customers', 'c1'), updated_at: '2026-01-01T00:00:00.000Z' },
      { id: outboxId('customers', 'c2'), updated_at: '2026-01-01T00:00:00.000Z' },
    ]);

    const rows = await listOutbox();
    expect(rows.map((row) => row.record_id)).toEqual(['c2']);
    expect(rows[0].updated_at).toBe('2026-01-09T00:00:00.000Z');
  });
});

describe('sync meta', () => {
  it('stores, reads and deletes values', async () => {
    expect(await getMeta('token')).toBeUndefined();
    await setMeta('token', 'abc');
    expect(await getMeta('token')).toBe('abc');
    await deleteMeta('token');
    expect(await getMeta('token')).toBeUndefined();
  });
});

describe('seed fields and outbox', () => {
  it('seeds use the shared fixed timestamp and are not queued', async () => {
    expect(SEED_TIME).toBe('2026-01-01T00:00:00.000Z');
    expect(await db.fields.count()).toBe(27);
    expect(await countOutbox()).toBe(0);
    const neck = await db.fields.get('127cd312-2d58-57c8-b73a-814dc1f10922');
    expect(neck?.updated_at).toBe(SEED_TIME);
    expect(neck?.created_at).toBe(SEED_TIME);
  });
});
