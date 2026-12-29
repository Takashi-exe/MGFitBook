import Dexie, { type EntityTable, type Transaction } from 'dexie';
import type {
  Customer,
  MeasurementDraft,
  MeasurementField,
  MeasurementSet,
} from './types';
import { SEED_FIELDS } from './seedFields';

export type SyncEntity = 'fields' | 'customers' | 'measurement_sets';

/** One pending change per record; `updated_at` is the record's version when queued. */
export interface OutboxEntry {
  /** `${entity}:${record_id}` so a record can only appear once. */
  id: string;
  entity: SyncEntity;
  record_id: string;
  updated_at: string;
}

export interface SyncMetaRow {
  key: string;
  value: string;
}

/** Tables shared by every Dexie version, so upgrades never forget one. */
const BASE_STORES = {
  customers: 'id, name, updated_at',
  fields: 'id, gender, [gender+position], updated_at',
  measurement_sets: 'id, customer_id, taken_at, updated_at',
  measurement_drafts: 'customer_id',
} as const;

export const SYNC_TIMESTAMP = '2026-01-01T00:00:00.000Z';

/**
 * The whole app reads and writes this IndexedDB database through Dexie.
 * The UI never talks to the network; the sync engine (src/sync/) runs beside
 * it and reads the outbox.
 *
 * Schema changes must add a new db.version(n).stores({...}) rather than edit
 * an old one, so existing phones upgrade in place.
 */
export class MGFitBookDatabase extends Dexie {
  customers!: EntityTable<Customer, 'id'>;
  fields!: EntityTable<MeasurementField, 'id'>;
  measurement_sets!: EntityTable<MeasurementSet, 'id'>;
  measurement_drafts!: EntityTable<MeasurementDraft, 'customer_id'>;
  outbox!: EntityTable<OutboxEntry, 'id'>;
  sync_meta!: EntityTable<SyncMetaRow, 'key'>;

  constructor(name = 'mg-fit-book') {
    super(name);

    this.version(1).stores({
      // Primary key first, then indexes used for lookups/sorting.
      customers: 'id, name, updated_at',
      fields: 'id, gender, [gender+position], updated_at',
      measurement_sets: 'id, customer_id, taken_at, updated_at',
      measurement_drafts: 'customer_id',
    });

    this.version(2)
      .stores({
        ...BASE_STORES,
        outbox: 'id, entity, record_id, updated_at, [entity+record_id]',
        sync_meta: 'key',
      })
      .upgrade(async (tx: Transaction) => {
        // Phase 1/2 devices seeded fields with "now". Normalise untouched seed
        // fields to the shared fixed timestamp so every device and the server
        // agree on their version (newest updated_at wins during sync).
        await normaliseSeedFields(tx);
      });
  }
}

async function normaliseSeedFields(tx: Transaction): Promise<void> {
  const table = tx.table<MeasurementField, string>('fields');
  const seeds = SEED_FIELDS;
  const rows = await table.bulkGet(seeds.map((field) => field.id));
  if (!rows) return;

  for (let index = 0; index < seeds.length; index += 1) {
    const seed = seeds[index];
    const row = rows[index];
    if (!row || row.deleted_at !== null) continue;
    if (row.name !== seed.name || row.gender !== seed.gender || row.position !== seed.position) {
      continue;
    }
    if (row.updated_at === SYNC_TIMESTAMP && row.created_at === SYNC_TIMESTAMP) continue;
    await table.put({ ...row, created_at: SYNC_TIMESTAMP, updated_at: SYNC_TIMESTAMP });
  }
}

export const db = new MGFitBookDatabase();
