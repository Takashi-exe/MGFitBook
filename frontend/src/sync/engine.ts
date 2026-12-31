import { ApiError, apiBaseUrl } from './api';
import { db, type OutboxEntry, type SyncEntity } from '../db/db';
import { clearPushed, enqueueChanges, listOutbox } from '../db/outbox';
import { deleteMeta, getMeta, setMeta } from '../db/syncMeta';
import { pickNewerRecords } from '../db/merge';
import type { Customer, MeasurementField, MeasurementSet } from '../db/types';

export const PUSH_CHUNK_SIZE = 200;
export const PULL_PAGE_LIMIT = 200;
const PULL_SAFETY_LIMIT = 5000;

/** Order matters: customers must exist before their measurement sets. */
const ENTITY_ORDER: readonly SyncEntity[] = ['fields', 'customers', 'measurement_sets'];

export interface Cursor {
  since: string;
  since_id: string | null;
}

export interface SyncResult {
  ok: boolean;
  pushed: number;
  pulled: number;
  error?: string;
  needsSignIn?: boolean;
  skipped?: 'offline' | 'signed_out' | 'busy';
}

interface PushResponse {
  results: Array<{ entity: string; id: string; status: string }>;
  server_time: string;
}

interface PullChange {
  entity: 'fields' | 'customers' | 'measurement_sets';
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface PullResponse {
  server_time: string;
  changes: PullChange[];
  next_cursor: { since: string; since_id?: string | null } | null;
  has_more: boolean;
}

export interface SyncFetcher {
  (input: string, init?: RequestInit): Promise<Response>;
}

export interface EngineOptions {
  fetcher?: SyncFetcher;
  /** Override for tests; production uses navigator.onLine. */
  isOnline?: () => boolean;
  baseUrl?: string;
}

let inFlight: Promise<SyncResult> | null = null;

function defaultOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return true;
  return navigator.onLine;
}

/**
 * Run one sync cycle: initial upload (first run), push outbox, pull changes.
 * Never throws: failures are saved as `last_error` and returned in the result.
 * Concurrent callers share the in-flight run instead of starting a second one.
 */
export function syncNow(options: EngineOptions = {}): Promise<SyncResult> {
  if (inFlight) return inFlight;
  inFlight = runSync(options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** True while a sync cycle is running (for UI buttons). */
export function isSyncing(): boolean {
  return inFlight !== null;
}

async function runSync(options: EngineOptions): Promise<SyncResult> {
  const isOnline = options.isOnline ?? defaultOnline;
  if (!isOnline()) {
    return { ok: false, pushed: 0, pulled: 0, skipped: 'offline' };
  }

  const token = await getMeta('token');
  if (!token) {
    return { ok: false, pushed: 0, pulled: 0, skipped: 'signed_out' };
  }

  try {
    const initial = await ensureInitialUploadQueued();

    let pushed = 0;
    let pulled = 0;

    const outbox = await listOutbox();
    if (outbox.length > 0) {
      pushed = await pushOutbox(token, outbox, options);
    }

    if (initial) {
      await setMeta('initial_upload_done', '1');
    }

    pulled = await pullAll(token, options);

    await setMeta('last_synced_at', new Date().toISOString());
    await deleteMeta('last_error');
    await deleteMeta('needs_sign_in');

    return { ok: true, pushed, pulled };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await setMeta('needs_sign_in', '1');
      await setMeta('last_error', 'Session expired. Sign in again.');
      return { ok: false, pushed: 0, pulled: 0, error: 'Session expired. Sign in again.', needsSignIn: true };
    }
    const message = error instanceof Error ? error.message : 'Sync failed.';
    await setMeta('last_error', message);
    return { ok: false, pushed: 0, pulled: 0, error: message };
  }
}

/**
 * On the first signed-in sync, queue every local record so data created before
 * signing in is uploaded. Upserts by record id make this safe to repeat even if
 * the app closes in the middle.
 */
async function ensureInitialUploadQueued(): Promise<boolean> {
  if ((await getMeta('initial_upload_done')) === '1') return false;

  const [fields, customers, sets] = await Promise.all([
    db.fields.toArray(),
    db.customers.toArray(),
    db.measurement_sets.toArray(),
  ]);

  await enqueueChanges([
    ...fields.map((field) => ({
      entity: 'fields' as const,
      record_id: field.id,
      updated_at: field.updated_at,
    })),
    ...customers.map((customer) => ({
      entity: 'customers' as const,
      record_id: customer.id,
      updated_at: customer.updated_at,
    })),
    ...sets.map((set) => ({
      entity: 'measurement_sets' as const,
      record_id: set.id,
      updated_at: set.updated_at,
    })),
  ]);

  return true;
}

async function readRecords(entry: OutboxEntry): Promise<unknown | undefined> {
  if (entry.entity === 'fields') return db.fields.get(entry.record_id);
  if (entry.entity === 'customers') return db.customers.get(entry.record_id);
  return db.measurement_sets.get(entry.record_id);
}

async function pushOutbox(
  token: string,
  outbox: OutboxEntry[],
  options: EngineOptions,
): Promise<number> {
  const ordered = [...outbox].sort(
    (a, b) =>
      ENTITY_ORDER.indexOf(a.entity) - ENTITY_ORDER.indexOf(b.entity) ||
      a.updated_at.localeCompare(b.updated_at) ||
      a.record_id.localeCompare(b.record_id),
  );

  let pushed = 0;

  for (let start = 0; start < ordered.length; start += PUSH_CHUNK_SIZE) {
    const chunk = ordered.slice(start, start + PUSH_CHUNK_SIZE);
    const payload: Record<SyncEntity, unknown[]> = {
      fields: [],
      customers: [],
      measurement_sets: [],
    };
    const sent: OutboxEntry[] = [];

    for (const entry of chunk) {
      const record = await readRecords(entry);
      if (!record) {
        // The record vanished locally (should not happen); stop queueing it.
        sent.push(entry);
        continue;
      }
      payload[entry.entity].push(record);
      sent.push(entry);
    }

    await postPush(token, payload, options);
    await clearPushed(sent.map((entry) => ({ id: entry.id, updated_at: entry.updated_at })));
    pushed += sent.length;
  }

  return pushed;
}

async function postPush(
  token: string,
  payload: Record<SyncEntity, unknown[]>,
  options: EngineOptions,
): Promise<PushResponse> {
  const url = joinUrl(options.baseUrl ?? apiBaseUrl(), 'sync/push/');
  const response = await (options.fetcher ?? fetch)(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Token ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const body = await safeJson(response);
  if (!response.ok) {
    const detail =
      body && typeof body === 'object' && typeof (body as { detail?: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : `Push failed (${response.status}).`;
    throw new ApiError(detail, response.status, body);
  }
  return body as PushResponse;
}

async function pullAll(token: string, options: EngineOptions): Promise<number> {
  let cursor = await readCursor();
  let total = 0;
  let pages = 0;

  while (pages < PULL_SAFETY_LIMIT) {
    pages += 1;
    const response = await getPullPage(token, cursor, options);
    if (response.changes.length > 0) {
      await applyChanges(response.changes);
      total += response.changes.length;
    }

    // `next_cursor` is the cursor of the last row on this page and is sent on
    // every non-empty page, including the last one. Saving it even when there
    // is no further page is what stops the next sync from downloading the same
    // records again.
    if (response.next_cursor) {
      cursor = {
        since: response.next_cursor.since,
        since_id: response.next_cursor.since_id ?? null,
      };
      await writeCursor(cursor);
    }

    if (!response.has_more) break;
  }

  return total;
}

async function getPullPage(
  token: string,
  cursor: Cursor | null,
  options: EngineOptions,
): Promise<PullResponse> {
  const params = new URLSearchParams({ limit: String(PULL_PAGE_LIMIT) });
  if (cursor) {
    params.set('since', cursor.since);
    if (cursor.since_id) params.set('since_id', cursor.since_id);
  }
  const url = `${joinUrl(options.baseUrl ?? apiBaseUrl(), 'sync/pull/')}?${params.toString()}`;
  const response = await (options.fetcher ?? fetch)(url, {
    method: 'GET',
    headers: { Accept: 'application/json', Authorization: `Token ${token}` },
  });

  const body = await safeJson(response);
  if (!response.ok) {
    const detail =
      body && typeof body === 'object' && typeof (body as { detail?: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : `Pull failed (${response.status}).`;
    throw new ApiError(detail, response.status, body);
  }
  return body as PullResponse;
}

async function readCursor(): Promise<Cursor | null> {
  const raw = await getMeta('cursor');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { since?: unknown; since_id?: unknown };
    if (typeof parsed.since !== 'string') return null;
    return {
      since: parsed.since,
      since_id: typeof parsed.since_id === 'string' ? parsed.since_id : null,
    };
  } catch {
    return null;
  }
}

async function writeCursor(cursor: Cursor): Promise<void> {
  await setMeta('cursor', JSON.stringify(cursor));
}

/**
 * Apply pulled records in one transaction. Newest updated_at wins (local copy
 * wins ties); pulled records are never added to the outbox.
 */
export async function applyChanges(changes: PullChange[]): Promise<void> {
  const fields = changes.filter((c) => c.entity === 'fields') as unknown as MeasurementField[];
  const customers = changes.filter(
    (c) => c.entity === 'customers',
  ) as unknown as Customer[];
  const sets = changes.filter(
    (c) => c.entity === 'measurement_sets',
  ) as unknown as MeasurementSet[];

  await db.transaction(
    'rw',
    db.fields,
    db.customers,
    db.measurement_sets,
    db.measurement_drafts,
    async () => {
    const fieldMerge = pickNewerRecords(
      await db.fields.bulkGet(fields.map((record) => record.id)),
      fields,
    );
    const customerMerge = pickNewerRecords(
      await db.customers.bulkGet(customers.map((record) => record.id)),
      customers,
    );
    const setMerge = pickNewerRecords(
      await db.measurement_sets.bulkGet(sets.map((record) => record.id)),
      sets,
    );

    const cleanField = (record: MeasurementField): MeasurementField => ({
      id: record.id,
      created_at: record.created_at,
      updated_at: record.updated_at,
      deleted_at: record.deleted_at ?? null,
      name: record.name,
      gender: record.gender,
      position: record.position,
    });
    const cleanCustomer = (record: Customer): Customer => ({
      id: record.id,
      created_at: record.created_at,
      updated_at: record.updated_at,
      deleted_at: record.deleted_at ?? null,
      name: record.name,
      phone: record.phone ?? '',
      gender: record.gender,
      notes: record.notes ?? '',
    });
    const cleanSet = (record: MeasurementSet): MeasurementSet => ({
      id: record.id,
      created_at: record.created_at,
      updated_at: record.updated_at,
      deleted_at: record.deleted_at ?? null,
      customer_id: record.customer_id,
      taken_at: record.taken_at,
      unit: record.unit,
      values: record.values,
      notes: record.notes ?? '',
    });

    if (fieldMerge.toPut.length > 0) {
      await db.fields.bulkPut(fieldMerge.toPut.map(cleanField));
    }
    if (customerMerge.toPut.length > 0) {
      await db.customers.bulkPut(customerMerge.toPut.map(cleanCustomer));
    }
    if (setMerge.toPut.length > 0) {
      await db.measurement_sets.bulkPut(setMerge.toPut.map(cleanSet));
    }

    // A pulled customer deletion makes any local draft meaningless.
    const deletedCustomerIds = customerMerge.toPut
      .filter((record) => record.deleted_at !== null)
      .map((record) => record.id);
    if (deletedCustomerIds.length > 0) {
      await db.measurement_drafts.bulkDelete(deletedCustomerIds);
    }
  });
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

async function safeJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
