export type Gender = 'M' | 'F';
export type Unit = 'in' | 'cm';

/** Every synced record carries these four fields (timestamps are ISO strings, UTC). */
export interface BaseRecord {
  id: string;
  created_at: string;
  updated_at: string;
  /** null while live; an ISO timestamp once soft-deleted. */
  deleted_at: string | null;
}

export interface Customer extends BaseRecord {
  name: string;
  /** Optional and NOT unique. Empty string when not given. */
  phone: string;
  gender: Gender;
  notes: string;
}

export interface MeasurementField extends BaseRecord {
  name: string;
  gender: Gender;
  /** Order within the gender, ascending (0-based). */
  position: number;
}

export interface MeasurementSet extends BaseRecord {
  customer_id: string;
  taken_at: string;
  unit: Unit;
  /** { field_id: number } — only filled fields are present. Numbers are in `unit`. */
  values: Record<string, number>;
  notes: string;
}

/**
 * Unsaved measurement-form state, keyed by customer_id. Not a synced domain
 * record and not part of backups: it only protects against interruptions.
 * `inputs` keeps raw text (e.g. "15.") exactly as typed.
 */
export interface MeasurementDraft {
  customer_id: string;
  taken_date: string;
  unit: Unit;
  inputs: Record<string, string>;
  notes: string;
  updated_at: string;
}
