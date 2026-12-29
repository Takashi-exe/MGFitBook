import { db } from './db';
import type { Customer, Gender, MeasurementField, MeasurementSet, Unit } from './types';
import { enqueueChanges } from './outbox';
import { pickNewerRecords } from './merge';
import { UUID_PATTERN } from '../lib/ids';
import { isIsoTimestamp, nowIso } from '../lib/time';

export { pickNewerRecords } from './merge';

export const BACKUP_FORMAT = 'mg-fit-book-backup';
export const BACKUP_VERSION = 1;

export type ImportMode = 'merge' | 'replace';

export interface BackupData {
  customers: Customer[];
  fields: MeasurementField[];
  measurement_sets: MeasurementSet[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exported_at: string;
  data: BackupData;
}

export interface BackupCounts {
  customers: number;
  fields: number;
  measurementSets: number;
}

export interface ImportSummary {
  /** Records written from the backup. */
  written: number;
  /** Records skipped in merge mode because the local copy was newer or equal. */
  keptLocal: number;
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

type Dict = Record<string, unknown>;

function fail(message: string): never {
  throw new BackupValidationError(message);
}

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(raw: Dict, key: string, path: string, allowEmpty = true): string {
  const value = raw[key];
  if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
    fail(`${path}.${key} must be ${allowEmpty ? 'text.' : 'non-empty text.'}`);
  }
  return value;
}

function readUuid(raw: Dict, key: string, path: string): string {
  const value = raw[key];
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    fail(`${path}.${key} must be a valid UUID.`);
  }
  return value;
}

function readIso(raw: Dict, key: string, path: string, nullable = false): string | null {
  const value = raw[key];
  if (nullable && value === null) return null;
  if (!isIsoTimestamp(value)) {
    fail(`${path}.${key} must be an ISO timestamp in UTC.`);
  }
  return value;
}

function readGender(raw: Dict, path: string): Gender {
  const value = raw.gender;
  if (value !== 'M' && value !== 'F') fail(`${path}.gender must be "M" or "F".`);
  return value;
}

function readBase(raw: Dict, path: string) {
  return {
    id: readUuid(raw, 'id', path),
    created_at: readIso(raw, 'created_at', path) as string,
    updated_at: readIso(raw, 'updated_at', path) as string,
    deleted_at: readIso(raw, 'deleted_at', path, true),
  };
}

function readRecord(raw: unknown, path: string): Dict {
  if (!isDict(raw)) fail(`${path} must be an object.`);
  return raw;
}

function validateCustomer(raw: unknown, path: string): Customer {
  const item = readRecord(raw, path);
  return {
    ...readBase(item, path),
    name: readString(item, 'name', path, false),
    phone: readString(item, 'phone', path),
    gender: readGender(item, path),
    notes: readString(item, 'notes', path),
  };
}

function validateField(raw: unknown, path: string): MeasurementField {
  const item = readRecord(raw, path);
  const position = item.position;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) {
    fail(`${path}.position must be a whole number of 0 or more.`);
  }
  return {
    ...readBase(item, path),
    name: readString(item, 'name', path, false),
    gender: readGender(item, path),
    position,
  };
}

function validateMeasurementSet(raw: unknown, path: string): MeasurementSet {
  const item = readRecord(raw, path);
  const unit = item.unit;
  if (unit !== 'in' && unit !== 'cm') fail(`${path}.unit must be "in" or "cm".`);

  const rawValues = item.values;
  if (!isDict(rawValues)) fail(`${path}.values must be an object.`);

  const values: Record<string, number> = {};
  const entries = Object.entries(rawValues);
  if (entries.length === 0) fail(`${path}.values must contain at least one measurement.`);

  for (const [fieldId, value] of entries) {
    if (!UUID_PATTERN.test(fieldId)) {
      fail(`${path}.values has an invalid field id "${fieldId}".`);
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      fail(`${path}.values["${fieldId}"] must be a number greater than zero.`);
    }
    values[fieldId] = value;
  }

  const takenAt = readIso(item, 'taken_at', path) as string;

  return {
    ...readBase(item, path),
    customer_id: readUuid(item, 'customer_id', path),
    taken_at: takenAt,
    unit: unit as Unit,
    values,
    notes: readString(item, 'notes', path),
  };
}

function collectIds(records: { id: string }[], label: string): Set<string> {
  const ids = new Set<string>();
  for (const record of records) {
    if (ids.has(record.id)) fail(`The backup contains a duplicate ${label} id: ${record.id}.`);
    ids.add(record.id);
  }
  return ids;
}

/**
 * Check an already-parsed value and return a clean copy containing only known
 * fields. Throws BackupValidationError with a human-readable message.
 */
export function validateBackup(value: unknown): BackupFile {
  if (!isDict(value) || value.format !== BACKUP_FORMAT) {
    fail('This file is not an MG Fit Book backup.');
  }
  if (value.version !== BACKUP_VERSION) {
    fail('This backup was made by a different version of MG Fit Book and cannot be imported.');
  }
  if (!isIsoTimestamp(value.exported_at)) {
    fail('The backup export date is missing or invalid.');
  }

  const data = value.data;
  if (!isDict(data)) fail('The backup is missing its data section.');
  if (!Array.isArray(data.customers)) fail('The backup is missing the customers list.');
  if (!Array.isArray(data.fields)) fail('The backup is missing the fields list.');
  if (!Array.isArray(data.measurement_sets)) fail('The backup is missing the measurement sets list.');

  const customers = data.customers.map((item, index) =>
    validateCustomer(item, `data.customers[${index}]`),
  );
  const fields = data.fields.map((item, index) => validateField(item, `data.fields[${index}]`));
  const measurementSets = data.measurement_sets.map((item, index) =>
    validateMeasurementSet(item, `data.measurement_sets[${index}]`),
  );

  const customerIds = collectIds(customers, 'customer');
  const fieldIds = collectIds(fields, 'field');
  collectIds(measurementSets, 'measurement set');

  for (const set of measurementSets) {
    if (!customerIds.has(set.customer_id)) {
      fail(`Measurement set ${set.id} belongs to a customer that is not in the backup.`);
    }
    for (const fieldId of Object.keys(set.values)) {
      if (!fieldIds.has(fieldId)) {
        fail(`Measurement set ${set.id} uses a field that is not in the backup.`);
      }
    }
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: value.exported_at,
    data: {
      customers,
      fields,
      measurement_sets: measurementSets,
    },
  };
}

/** Parse backup file text. Throws BackupValidationError on any problem. */
export function parseBackup(text: string): BackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new BackupValidationError('That file is not valid JSON.');
  }
  return validateBackup(parsed);
}

function sortById<T extends { id: string }>(records: T[]): T[] {
  return [...records].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Everything in the three domain tables, including soft-deleted rows, so a
 * backup restores deletes faithfully. Drafts are unsaved working state and
 * are deliberately left out.
 */
export async function buildBackup(exportedAt: string = nowIso()): Promise<BackupFile> {
  return db.transaction('r', db.customers, db.fields, db.measurement_sets, async () => {
    const [customers, fields, measurementSets] = await Promise.all([
      db.customers.toArray(),
      db.fields.toArray(),
      db.measurement_sets.toArray(),
    ]);

    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exported_at: exportedAt,
      data: {
        customers: sortById(customers),
        fields: sortById(fields),
        measurement_sets: sortById(measurementSets),
      },
    };
  });
}

export function countBackup(
  backup: BackupFile,
  options: { liveOnly?: boolean } = {},
): BackupCounts {
  const isCounted = (record: { deleted_at: string | null }) =>
    !options.liveOnly || record.deleted_at === null;

  return {
    customers: backup.data.customers.filter(isCounted).length,
    fields: backup.data.fields.filter(isCounted).length,
    measurementSets: backup.data.measurement_sets.filter(isCounted).length,
  };
}

/**
 * Merge keeps local records and applies newer ones from the backup.
 * Replace clears this device's data (including drafts) and restores the
 * backup exactly. Both run in one IndexedDB transaction.
 *
 * Imported records count as local edits: they are queued in the outbox so
 * the next sync uploads them.
 */
export async function importBackup(
  backup: BackupFile,
  mode: ImportMode,
): Promise<ImportSummary> {
  const clean = validateBackup(backup);
  const { customers, fields, measurement_sets: measurementSets } = clean.data;
  let written = 0;
  let keptLocal = 0;

  await db.transaction(
    'rw',
    db.customers,
    db.fields,
    db.measurement_sets,
    db.measurement_drafts,
    db.outbox,
    async () => {
      if (mode === 'replace') {
        await db.customers.clear();
        await db.fields.clear();
        await db.measurement_sets.clear();
        await db.measurement_drafts.clear();
        await db.outbox.clear();

        await db.customers.bulkPut(customers);
        await db.fields.bulkPut(fields);
        await db.measurement_sets.bulkPut(measurementSets);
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
          ...measurementSets.map((set) => ({
            entity: 'measurement_sets' as const,
            record_id: set.id,
            updated_at: set.updated_at,
          })),
        ]);

        written = customers.length + fields.length + measurementSets.length;
        keptLocal = 0;
        return;
      }

      if (mode !== 'merge') throw new Error('Unknown import mode.');

      const customerMerge = pickNewerRecords(
        await db.customers.bulkGet(customers.map((customer) => customer.id)),
        customers,
      );
      const fieldMerge = pickNewerRecords(
        await db.fields.bulkGet(fields.map((field) => field.id)),
        fields,
      );
      const setMerge = pickNewerRecords(
        await db.measurement_sets.bulkGet(measurementSets.map((set) => set.id)),
        measurementSets,
      );

      if (customerMerge.toPut.length > 0) await db.customers.bulkPut(customerMerge.toPut);
      if (fieldMerge.toPut.length > 0) await db.fields.bulkPut(fieldMerge.toPut);
      if (setMerge.toPut.length > 0) await db.measurement_sets.bulkPut(setMerge.toPut);

      await enqueueChanges([
        ...fieldMerge.toPut.map((field) => ({
          entity: 'fields' as const,
          record_id: field.id,
          updated_at: field.updated_at,
        })),
        ...customerMerge.toPut.map((customer) => ({
          entity: 'customers' as const,
          record_id: customer.id,
          updated_at: customer.updated_at,
        })),
        ...setMerge.toPut.map((set) => ({
          entity: 'measurement_sets' as const,
          record_id: set.id,
          updated_at: set.updated_at,
        })),
      ]);

      written = customerMerge.toPut.length + fieldMerge.toPut.length + setMerge.toPut.length;
      keptLocal = customerMerge.keptLocal + fieldMerge.keptLocal + setMerge.keptLocal;

      // Drafts only make sense for customers who are still live afterwards.
      const liveCustomerIds = new Set(
        (await db.customers.toArray())
          .filter((customer) => customer.deleted_at === null)
          .map((customer) => customer.id),
      );
      const staleDrafts = (await db.measurement_drafts.toArray())
        .map((draft) => draft.customer_id)
        .filter((customerId) => !liveCustomerIds.has(customerId));
      if (staleDrafts.length > 0) await db.measurement_drafts.bulkDelete(staleDrafts);
    },
  );

  return { written, keptLocal };
}
