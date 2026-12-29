import { db } from './db';
import { enqueueChange } from './outbox';
import type {
  MeasurementDraft,
  MeasurementField,
  MeasurementSet,
  Unit,
} from './types';
import { createId } from '../lib/ids';
import { formatNumberForInput } from '../lib/numbers';
import { nowIso } from '../lib/time';

export interface NewMeasurementSetInput {
  customer_id: string;
  taken_at: string;
  unit: Unit;
  values: Record<string, number>;
  notes: string;
}

/** Form state for the measurement screen (raw strings until saved). */
export interface MeasurementFormValues {
  taken_date: string;
  unit: Unit;
  inputs: Record<string, string>;
  notes: string;
}

function cleanSetInput(input: NewMeasurementSetInput) {
  if (input.unit !== 'in' && input.unit !== 'cm') {
    throw new Error('Choose inches or centimetres.');
  }

  const takenAt = new Date(input.taken_at);
  if (!input.taken_at || Number.isNaN(takenAt.getTime())) {
    throw new Error('Enter a valid date.');
  }

  const values: Record<string, number> = {};
  for (const [fieldId, value] of Object.entries(input.values ?? {})) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new Error('Measurements must be numbers greater than zero.');
    }
    values[fieldId] = value;
  }
  if (Object.keys(values).length === 0) {
    throw new Error('Enter at least one measurement.');
  }

  return {
    taken_at: takenAt.toISOString(),
    unit: input.unit,
    values,
    notes: input.notes.trim(),
  };
}

/** Newest taken_at first; ties (two sets on one day) go to the most recently created. */
export function sortSetsNewestFirst<
  T extends Pick<MeasurementSet, 'taken_at' | 'created_at' | 'id'>,
>(sets: readonly T[]): T[] {
  return [...sets].sort(
    (a, b) =>
      b.taken_at.localeCompare(a.taken_at) ||
      b.created_at.localeCompare(a.created_at) ||
      b.id.localeCompare(a.id),
  );
}

/** Live measurement sets for a customer, newest first. */
export async function listMeasurementSets(customerId: string): Promise<MeasurementSet[]> {
  const sets = await db.measurement_sets.where('customer_id').equals(customerId).toArray();
  return sortSetsNewestFirst(sets.filter((set) => set.deleted_at === null));
}

export async function getLatestMeasurementSet(
  customerId: string,
): Promise<MeasurementSet | undefined> {
  const sets = await listMeasurementSets(customerId);
  return sets[0];
}

/**
 * Always INSERT a new set — history is never overwritten.
 * Clearing the customer's draft happens in the same transaction, so an
 * interruption can never leave both a saved set and its old draft behind.
 */
export async function createMeasurementSet(
  input: NewMeasurementSetInput,
  at: string = nowIso(),
): Promise<MeasurementSet> {
  const clean = cleanSetInput(input);

  return db.transaction(
    'rw',
    db.customers,
    db.measurement_sets,
    db.measurement_drafts,
    db.outbox,
    async () => {
      const customer = await db.customers.get(input.customer_id);
      if (!customer || customer.deleted_at !== null) {
        throw new Error('Customer not found.');
      }

      const set: MeasurementSet = {
        id: createId(),
        customer_id: input.customer_id,
        ...clean,
        created_at: at,
        updated_at: at,
        deleted_at: null,
      };
      await db.measurement_sets.add(set);
      await enqueueChange('measurement_sets', set.id, set.updated_at);
      await db.measurement_drafts.delete(input.customer_id);
      return set;
    },
  );
}

/**
 * Values a brand-new measurement form starts with: the customer's latest
 * saved set, limited to fields that are still live for their current gender.
 * Falls back to inches and blanks when there is nothing to copy.
 */
export function buildMeasurementPrefill(
  liveFields: readonly MeasurementField[],
  latestSet: MeasurementSet | undefined,
  today: string,
): MeasurementFormValues {
  const inputs: Record<string, string> = {};
  let matched = 0;

  for (const field of liveFields) {
    const value = latestSet?.values[field.id];
    if (value !== undefined) {
      inputs[field.id] = formatNumberForInput(value);
      matched += 1;
    } else {
      inputs[field.id] = '';
    }
  }

  return {
    taken_date: today,
    unit: latestSet && matched > 0 ? latestSet.unit : 'in',
    inputs,
    notes: '',
  };
}

/** Restore a draft over the current live field list (new fields start blank). */
export function applyDraftToForm(
  draft: MeasurementDraft,
  liveFields: readonly MeasurementField[],
): MeasurementFormValues {
  const inputs: Record<string, string> = {};
  for (const field of liveFields) {
    inputs[field.id] = draft.inputs[field.id] ?? '';
  }

  return {
    taken_date: draft.taken_date,
    unit: draft.unit,
    inputs,
    notes: draft.notes,
  };
}
