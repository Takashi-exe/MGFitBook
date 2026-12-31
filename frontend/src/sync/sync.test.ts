import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/db';
import { createCustomer, updateCustomer } from '../db/customers';
import { addField, moveField, renameField, softDeleteField } from '../db/fields';
import { createMeasurementSet } from '../db/measurementSets';
import { countOutbox, listOutbox } from '../db/outbox';
import { getMeta, setMeta } from '../db/syncMeta';
import { loginWithPassword, storeSignIn, clearSignIn } from './auth';
import { syncNow } from './engine';
import { resetDatabase } from '../test/db';
import { customerInput } from '../test/factories';
import { SEED_FIELDS } from '../db/seedFields';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-01-02T09:00:00.000Z';
const T3 = '2026-01-03T09:00:00.000Z';
const SERVER_TIME = '2026-02-01T10:00:00.000Z';

const BUST = SEED_FIELDS.find((field) => field.gender === 'F' && field.name === 'bust')!.id;

interface Call {
  url: string;
  init?: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A scripted fake server for push/pull. */
function makeFetcher(options: {
  pushStatus?: number;
  pushBody?: unknown;
  pull?: (url: URL) => Response;
}) {
  const calls: Call[] = [];
  const fetcher = async (input: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url: input, init });
    if (input.includes('/sync/push/')) {
      return jsonResponse(
        options.pushBody ?? { results: [], server_time: SERVER_TIME },
        options.pushStatus ?? 200,
      );
    }
    if (input.includes('/sync/pull/')) {
      if (options.pull) return options.pull(new URL(input, 'http://localhost'));
      return jsonResponse({
        server_time: SERVER_TIME,
        changes: [],
        next_cursor: null,
        has_more: false,
      });
    }
    if (input.includes('/auth/login/')) {
      return jsonResponse({ token: 'tok-123', username: 'designer' });
    }
    throw new Error(`Unexpected request ${input}`);
  };
  return { fetcher, calls };
}

const pushBody = (call: Call) => JSON.parse(String(call.init?.body)) as Record<string, unknown[]>;

beforeEach(async () => {
  await resetDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('login', () => {
  it('signs in, stores the token and clears sync progress', async () => {
    await setMeta('cursor', JSON.stringify({ since: T1, since_id: null }));
    await setMeta('initial_upload_done', '1');
    await setMeta('needs_sign_in', '1');

    const { fetcher } = makeFetcher({});
    vi.stubGlobal('fetch', fetcher);
    const result = await loginWithPassword('designer', 'secret-pass-1');
    expect(result.token).toBe('tok-123');

    await storeSignIn(result);
    expect(await getMeta('token')).toBe('tok-123');
    expect(await getMeta('username')).toBe('designer');
    expect(await getMeta('cursor')).toBeUndefined();
    expect(await getMeta('initial_upload_done')).toBeUndefined();
    expect(await getMeta('needs_sign_in')).toBeUndefined();
  });

  it('signing out clears the token but keeps local data', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await setMeta('token', 'tok');
    await setMeta('username', 'designer');

    await clearSignIn();

    expect(await getMeta('token')).toBeUndefined();
    expect(await db.customers.get(customer.id)).toBeDefined();
  });
});

describe('outbox from repository writes', () => {
  it('queues one row per changed record and coalesces repeat edits', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await updateCustomer(customer.id, customerInput({ name: 'Ada N.' }), T2);

    const afterCustomer = await listOutbox();
    expect(afterCustomer).toHaveLength(1);
    expect(afterCustomer[0]).toMatchObject({
      entity: 'customers',
      record_id: customer.id,
      updated_at: T2,
    });

    await createMeasurementSet(
      { customer_id: customer.id, taken_at: T2, unit: 'in', values: { [BUST]: 36 }, notes: '' },
      T2,
    );
    const field = await addField('F', 'inseam', T2);
    await renameField(field.id, 'inside leg', T3);
    await softDeleteField(field.id, T3);

    const rows = await listOutbox();
    expect(rows.filter((row) => row.entity === 'fields')).toHaveLength(1);
    expect(rows.find((row) => row.entity === 'fields')?.updated_at).toBe(T3);
    expect(rows.filter((row) => row.entity === 'measurement_sets')).toHaveLength(1);
    expect(await countOutbox()).toBe(3);
  });

  it('queues each field whose position moved', async () => {
    const male = SEED_FIELDS.filter((field) => field.gender === 'M');
    await moveField(male[0].id, 'down', T1);
    const entries = await listOutbox();
    expect(entries.map((entry) => entry.entity)).toEqual(['fields', 'fields']);
    expect(new Set(entries.map((entry) => entry.record_id))).toEqual(
      new Set([male[0].id, male[1].id]),
    );
  });
});

describe('syncNow', () => {
  it('does nothing when offline', async () => {
    await setMeta('token', 'tok');
    const { fetcher, calls } = makeFetcher({});
    const result = await syncNow({ fetcher, isOnline: () => false });
    expect(result).toMatchObject({ ok: false, skipped: 'offline' });
    expect(calls).toHaveLength(0);
  });

  it('does nothing when signed out', async () => {
    const { fetcher, calls } = makeFetcher({});
    const result = await syncNow({ fetcher, isOnline: () => true });
    expect(result).toMatchObject({ ok: false, skipped: 'signed_out' });
    expect(calls).toHaveLength(0);
  });

  it('uploads existing local data once, then pushes only real changes', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await createMeasurementSet(
      { customer_id: customer.id, taken_at: T1, unit: 'in', values: { [BUST]: 36.5 }, notes: '' },
      T1,
    );
    await setMeta('token', 'tok');
    // Pretend the outbox was lost but data existed before signing in.
    await db.outbox.clear();

    const { fetcher, calls } = makeFetcher({});
    const first = await syncNow({ fetcher, isOnline: () => true });

    expect(first).toMatchObject({ ok: true });
    const push = calls.find((call) => call.url.includes('/sync/push/'));
    expect(push).toBeDefined();
    const body = pushBody(push!);
    expect(body.fields).toHaveLength(27);
    expect(body.customers).toHaveLength(1);
    expect(body.measurement_sets).toHaveLength(1);
    expect(await countOutbox()).toBe(0);
    expect(await getMeta('initial_upload_done')).toBe('1');

    // A second sync sends nothing when nothing changed.
    calls.length = 0;
    await syncNow({ fetcher, isOnline: () => true });
    expect(calls.some((call) => call.url.includes('/sync/push/'))).toBe(false);
    expect(calls.some((call) => call.url.includes('/sync/pull/'))).toBe(true);
  });

  it('never duplicates pre-existing data when the initial upload runs again', async () => {
    await createCustomer(customerInput(), T1);
    await setMeta('token', 'tok');
    await db.outbox.clear();

    const { fetcher, calls } = makeFetcher({});
    await syncNow({ fetcher });
    const firstIds = pushBody(calls.find((call) => call.url.includes('/sync/push/'))!).customers;

    // Force the initial upload to run again (e.g. app closed before the flag saved).
    await setMeta('initial_upload_done', '0');
    const second = await syncNow({ fetcher });

    // Pre-existing records are queued by id, so there is still one customer.
    expect(second.pushed).toBeGreaterThan(0);
    const pushBodies = calls
      .filter((call) => call.url.includes('/sync/push/'))
      .map((call) => pushBody(call));
    expect(pushBodies).toHaveLength(2);
    expect((pushBodies[1].customers as { id: string }[]).map((row) => row.id)).toEqual(
      (firstIds as { id: string }[]).map((row) => row.id),
    );
    expect(await db.customers.count()).toBe(1);
  });

  it('clears outbox entries after a successful push and keeps them after a failure', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');

    const failing = makeFetcher({ pushStatus: 500, pushBody: { detail: 'boom' } });
    const failed = await syncNow({ fetcher: failing.fetcher });
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe('boom');
    expect(await getMeta('last_error')).toBe('boom');
    expect(await countOutbox()).toBe(1);

    const working = makeFetcher({});
    const retried = await syncNow({ fetcher: working.fetcher });
    expect(retried.ok).toBe(true);
    expect(await countOutbox()).toBe(0);
    expect(await getMeta('last_error')).toBeUndefined();
    expect(await getMeta('last_synced_at')).toBeTruthy();
    const sent = pushBody(working.calls.find((c) => c.url.includes('/sync/push/'))!);
    expect((sent.customers as { id: string; name: string }[])[0]).toMatchObject({
      id: customer.id,
      name: 'Ada Obi',
    });
  });

  it('marks the session as expired on 401', async () => {
    await createCustomer(customerInput(), T1);
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');

    const { fetcher } = makeFetcher({ pushStatus: 401, pushBody: { detail: 'Invalid token.' } });
    const result = await syncNow({ fetcher });

    expect(result).toMatchObject({ ok: false, needsSignIn: true });
    expect(await getMeta('needs_sign_in')).toBe('1');
    expect(await countOutbox()).toBe(1);
  });

  it('sends customers before measurement sets in one push request', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await createMeasurementSet(
      { customer_id: customer.id, taken_at: T1, unit: 'in', values: { [BUST]: 36 }, notes: '' },
      T1,
    );
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');

    const { fetcher, calls } = makeFetcher({});
    await syncNow({ fetcher });

    const body = pushBody(calls[0]);
    expect((body.customers as { id: string }[])[0].id).toBe(customer.id);
    expect((body.measurement_sets as { customer_id: string }[])[0].customer_id).toBe(customer.id);
  });
});

describe('pull', () => {
  it('applies newer server records without queueing and keeps newer local ones', async () => {
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');

    // Local customer is newer than the server copy.
    const local = await createCustomer(customerInput({ name: 'Local newer' }), T3);
    await db.outbox.clear();

    const serverCustomerId = '22222222-2222-4222-8222-222222222222';
    const serverSetId = '33333333-3333-4333-8333-333333333333';
    const { fetcher } = makeFetcher({
      pull: () =>
        jsonResponse({
          server_time: SERVER_TIME,
          changes: [
            {
              entity: 'customers',
              id: local.id,
              created_at: T1,
              updated_at: T1,
              deleted_at: null,
              name: 'Server older',
              phone: '',
              gender: 'F',
              notes: '',
            },
            {
              entity: 'customers',
              id: serverCustomerId,
              created_at: T1,
              updated_at: T2,
              deleted_at: null,
              name: 'From server',
              phone: '0803',
              gender: 'M',
              notes: '',
            },
            {
              entity: 'measurement_sets',
              id: serverSetId,
              created_at: T1,
              updated_at: T2,
              deleted_at: null,
              customer_id: serverCustomerId,
              taken_at: T1,
              unit: 'cm',
              values: { [BUST]: 91 },
              notes: '',
            },
          ],
          next_cursor: null,
          has_more: false,
        }),
    });

    const result = await syncNow({ fetcher });

    expect(result).toMatchObject({ ok: true, pulled: 3 });
    expect((await db.customers.get(local.id))?.name).toBe('Local newer');
    expect((await db.customers.get(serverCustomerId))?.name).toBe('From server');
    expect((await db.measurement_sets.get(serverSetId))?.values[BUST]).toBe(91);
    // Pulled records are not local changes.
    expect(await countOutbox()).toBe(0);
  });

  it('follows has_more using the saved cursor and stops at the end', async () => {
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');

    const firstId = 'aaaa0000-0000-4000-8000-000000000001';
    const secondId = 'aaaa0000-0000-4000-8000-000000000002';
    const urls: string[] = [];
    const { fetcher } = makeFetcher({
      pull: (url) => {
        urls.push(url.search);
        if (!url.searchParams.get('since')) {
          return jsonResponse({
            server_time: SERVER_TIME,
            changes: [
              {
                entity: 'fields',
                id: firstId,
                created_at: T1,
                updated_at: T1,
                deleted_at: null,
                name: 'first',
                gender: 'F',
                position: 99,
              },
            ],
            next_cursor: { since: T1, since_id: firstId },
            has_more: true,
          });
        }
        return jsonResponse({
          server_time: SERVER_TIME,
          changes: [
            {
              entity: 'fields',
              id: secondId,
              created_at: T1,
              updated_at: T1,
              deleted_at: null,
              name: 'second',
              gender: 'F',
              position: 100,
            },
          ],
          next_cursor: null,
          has_more: false,
        });
      },
    });

    const result = await syncNow({ fetcher });

    expect(result).toMatchObject({ ok: true, pulled: 2 });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('since=');
    expect(urls[1]).toContain(`since_id=${firstId}`);
    expect((await db.fields.get(firstId))?.name).toBe('first');
    expect((await db.fields.get(secondId))?.name).toBe('second');
    const cursor = JSON.parse((await getMeta('cursor')) ?? '{}');
    expect(cursor).toEqual({ since: T1, since_id: firstId });
  });

  it('saves the cursor from the final page so the next sync resumes from it', async () => {
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');

    const fieldId = 'bbbb0000-0000-4000-8000-000000000001';
    const finalCursor = { since: '2026-02-01T10:00:00.123456Z', since_id: fieldId };
    const urls: string[] = [];
    const { fetcher } = makeFetcher({
      pull: (url) => {
        urls.push(url.search);
        if (!url.searchParams.get('since')) {
          return jsonResponse({
            server_time: SERVER_TIME,
            changes: [
              {
                entity: 'fields',
                id: fieldId,
                created_at: T1,
                updated_at: T1,
                deleted_at: null,
                name: 'single page',
                gender: 'F',
                position: 99,
              },
            ],
            next_cursor: finalCursor,
            has_more: false,
          });
        }
        return jsonResponse({
          server_time: SERVER_TIME,
          changes: [],
          next_cursor: null,
          has_more: false,
        });
      },
    });

    await syncNow({ fetcher });

    expect(JSON.parse((await getMeta('cursor')) ?? '{}')).toEqual(finalCursor);
    expect((await db.fields.get(fieldId))?.name).toBe('single page');

    // The next sync sends the saved cursor instead of starting over.
    await syncNow({ fetcher });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('since=2026-02-01T10%3A00%3A00.123456Z');
    expect(urls[1]).toContain(`since_id=${fieldId}`);
  });

  it('handles a pulled soft delete and drops the matching draft', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');
    await db.outbox.clear();
    await db.measurement_drafts.put({
      customer_id: customer.id,
      taken_date: '2026-01-01',
      unit: 'in',
      inputs: {},
      notes: 'draft',
      updated_at: T1,
    });

    const { fetcher } = makeFetcher({
      pull: () =>
        jsonResponse({
          server_time: SERVER_TIME,
          changes: [
            {
              entity: 'customers',
              id: customer.id,
              created_at: T1,
              updated_at: T3,
              deleted_at: T3,
              name: customer.name,
              phone: customer.phone,
              gender: 'F',
              notes: '',
            },
          ],
          next_cursor: null,
          has_more: false,
        }),
    });

    await syncNow({ fetcher });

    expect((await db.customers.get(customer.id))?.deleted_at).toBe(T3);
    expect(await db.measurement_drafts.get(customer.id)).toBeUndefined();
  });
});

describe('API base URL', () => {
  it('uses VITE_API_BASE_URL for push and pull when no baseUrl override is given', async () => {
    await createCustomer(customerInput(), T1);
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com/root/');

    const { fetcher, calls } = makeFetcher({});
    const result = await syncNow({ fetcher, isOnline: () => true });

    expect(result).toMatchObject({ ok: true });
    const urls = calls.map((call) => call.url);
    expect(urls).toContain('https://api.example.com/root/sync/push/');
    expect(urls.some((url) => url.startsWith('https://api.example.com/root/sync/pull/'))).toBe(
      true,
    );
    expect(urls.every((url) => !url.startsWith('/api'))).toBe(true);
  });

  it('falls back to /api when VITE_API_BASE_URL is empty', async () => {
    await setMeta('token', 'tok');
    await setMeta('initial_upload_done', '1');
    vi.stubEnv('VITE_API_BASE_URL', '');

    const { fetcher, calls } = makeFetcher({});
    await syncNow({ fetcher, isOnline: () => true });

    expect(calls.some((call) => call.url.startsWith('/api/sync/pull/'))).toBe(true);
  });
});

describe('useSyncStatus helpers', () => {
  it('relative time labels the last sync clearly', async () => {
    const { formatRelativeTime } = await import('../lib/time');
    const now = new Date('2026-01-05T12:00:00.000Z');
    expect(formatRelativeTime('2026-01-05T11:59:40.000Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-01-05T11:55:00.000Z', now)).toBe('5 min ago');
    expect(formatRelativeTime('2026-01-05T09:00:00.000Z', now)).toBe('3 hours ago');
    expect(formatRelativeTime('2026-01-04T11:00:00.000Z', now)).toBe('yesterday');
    expect(formatRelativeTime('2026-01-02T12:00:00.000Z', now)).toBe('3 days ago');
  });
});
