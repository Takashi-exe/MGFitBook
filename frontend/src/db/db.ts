import Dexie, { type EntityTable } from 'dexie';
import type {
  Customer,
  MeasurementDraft,
  MeasurementField,
  MeasurementSet,
} from './types';

/**
 * The whole app reads and writes this IndexedDB database through Dexie.
 * The UI never talks to the network; Phase 3 sync will run beside it.
 *
 * Schema changes in later phases must add db.version(2).stores({...}) rather
 * than editing version 1, so existing phones upgrade in place.
 */
export class MGFitBookDatabase extends Dexie {
  customers!: EntityTable<Customer, 'id'>;
  fields!: EntityTable<MeasurementField, 'id'>;
  measurement_sets!: EntityTable<MeasurementSet, 'id'>;
  measurement_drafts!: EntityTable<MeasurementDraft, 'customer_id'>;

  constructor(name = 'mg-fit-book') {
    super(name);

    this.version(1).stores({
      // Primary key first, then indexes used for lookups/sorting.
      customers: 'id, name, updated_at',
      fields: 'id, gender, [gender+position], updated_at',
      measurement_sets: 'id, customer_id, taken_at, updated_at',
      measurement_drafts: 'customer_id',
    });
  }
}

export const db = new MGFitBookDatabase();
