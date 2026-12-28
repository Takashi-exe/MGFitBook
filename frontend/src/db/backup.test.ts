import { beforeEach, describe, expect, it } from 'vitest';
import {
  BackupValidationError,
  buildBackup,
  countBackup,
  importBackup,
  parseBackup,
  pickNewerRecords,
  validateBackup,
  type BackupFile,
} from './backup';
import { createCustomer, listCustomers, softDeleteCustomer } from './customers';
import { saveDraft } from './drafts';
import { addField, listFields, renameField, softDeleteField } from './fields';
import { createMeasurementSet, listMeasurementSets } from './measurementSets';
import { db } from './db';
import { SEED_FIELDS } from './seedFields';
import type { Customer, MeasurementField, MeasurementSet } from './types';
import { customerInput } from '../test/factories';
import { resetDatabase } from '../test/db';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-01-02T09:00:00.000Z';
const T3 = '2026-01-03T09:00:00.000Z';
const T4 = '2026-01-04T09:00:00.000Z';
const T5 = '2026-01-05T09:00:00.000Z';
const OLD = '2025-12-31T00:00:00.000Z';

const femaleField = (name: string) =>
  SEED_FIELDS.find((field) => field.gender === 'F' && field.name === name)!;

const BUST = femaleField('bust').id;
const WAIST = femaleField('waist').id;

const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const C3 = '33333333-3333-4333-8333-333333333333';
const C4 = '44444444-4444-4444-8444-444444444444';
const S1 = '55555555-5555-4555-8555-555555555555';
const S2 = '66666666-6666-4666-8666-666666666666';
const S_LOCAL_ONLY = '77777777-7777-4777-8777-777777777777';

function validBackup(): BackupFile {
  return {
    format: 'mg-fit-book-backup',
    version: 1,
    exported_at: T1,
    data: {
      customers: [
        {
          id: C1,
          name: 'Ada Obi',
          phone: '08031234567',
          gender: 'F',
          notes: '',
          created_at: T1,
          updated_at: T1,
          deleted_at: null,
        },
      ],
      fields: [
        {
          id: BUST,
          name: 'bust',
          gender: 'F',
          position: 0,
          created_at: T1,
          updated_at: T1,
          deleted_at: null,
        },
      ],
      measurement_sets: [
        {
          id: S1,
          customer_id: C1,
          taken_at: T1,
          unit: 'in',
          values: { [BUST]: 36 },
          notes: '',
          created_at: T1,
          updated_at: T1,
          deleted_at: null,
        },
      ],
    },
  };
}

/** A mutable deep copy for building invalid files. */
function mutableBackup(): any {
  return JSON.parse(JSON.stringify(validBackup())) as any;
}

function byId<T extends { id: string }>(records: T[]): T[] {
  return [...records].sort((a, b) => a.id.localeCompare(b.id));
}

async function snapshot() {
  const [customers, fields, sets, drafts] = await Promise.all([
    db.customers.toArray(),
    db.fields.toArray(),
    db.measurement_sets.toArray(),
    db.measurement_drafts.toArray(),
  ]);
  return {
    customers: byId(customers),
    fields: byId(fields),
    sets: byId(sets),
    drafts: [...drafts].sort((a, b) => a.customer_id.localeCompare(b.customer_id)),
  };
}

beforeEach(async () => {
  await resetDatabase();
});

describe('validateBackup and parseBackup', () => {
  it('accepts a valid backup and returns a clean copy', () => {
    const result = validateBackup(validBackup());
    expect(result).toEqual(validBackup());
    expect(result).not.toBe(validBackup());
  });

  it('round-trips through JSON text', () => {
    expect(parseBackup(JSON.stringify(validBackup()))).toEqual(validBackup());
  });

  it('rejects files that are not MG Fit Book backups', () => {
    expect(() => parseBackup('not json')).toThrow(BackupValidationError);
    expect(() => parseBackup('"just a string"')).toThrow('not an MG Fit Book backup');
    expect(() => parseBackup('[]')).toThrow('not an MG Fit Book backup');

    const wrongFormat = mutableBackup();
    wrongFormat.format = 'some-other-app';
    expect(() => validateBackup(wrongFormat)).toThrow('not an MG Fit Book backup');

    const wrongVersion = mutableBackup();
    wrongVersion.version = 2;
    expect(() => validateBackup(wrongVersion)).toThrow('different version');
  });

  it('rejects missing lists and bad export dates', () => {
    for (const key of ['customers', 'fields', 'measurement_sets']) {
      const noList = mutableBackup();
      delete noList.data[key];
      expect(() => validateBackup(noList)).toThrow(`missing the ${key.replace('_', ' ')} list`);
    }
    const noData = mutableBackup();
    delete noData.data;
    expect(() => validateBackup(noData)).toThrow('missing its data section');

    const badDate = mutableBackup();
    badDate.exported_at = 'yesterday';
    expect(() => validateBackup(badDate)).toThrow('export date');
  });

  it('rejects bad customer and field records', () => {
    const cases: Array<[string, (b: any) => void, string]> = [
      ['empty customer name', (b) => (b.data.customers[0].name = '   '), 'name'],
      ['bad gender', (b) => (b.data.customers[0].gender = 'X'), 'gender'],
      ['non-string phone', (b) => (b.data.customers[0].phone = 123), 'phone'],
      ['bad UUID', (b) => (b.data.customers[0].id = 'ada'), 'valid UUID'],
      ['bad updated_at', (b) => (b.data.customers[0].updated_at = '2026-01-01'), 'updated_at'],
      ['bad deleted_at', (b) => (b.data.customers[0].deleted_at = 'soon'), 'deleted_at'],
      ['missing deleted_at', (b) => delete b.data.customers[0].deleted_at, 'deleted_at'],
      ['negative position', (b) => (b.data.fields[0].position = -1), 'position'],
      ['fractional position', (b) => (b.data.fields[0].position = 1.5), 'position'],
      ['customer not object', (b) => (b.data.customers[0] = 'Ada'), 'must be an object'],
    ];

    for (const [label, mutate, message] of cases) {
      const backup = mutableBackup();
      mutate(backup);
      expect(() => validateBackup(backup), label).toThrow(message);
    }
  });

  it('rejects bad measurement sets', () => {
    const cases: Array<[string, (b: any) => void, string]> = [
      ['bad unit', (b) => (b.data.measurement_sets[0].unit = 'mm'), 'unit'],
      ['empty values', (b) => (b.data.measurement_sets[0].values = {}), 'at least one measurement'],
      ['zero value', (b) => (b.data.measurement_sets[0].values[BUST] = 0), 'greater than zero'],
      ['negative value', (b) => (b.data.measurement_sets[0].values[BUST] = -2), 'greater than zero'],
      ['text value', (b) => (b.data.measurement_sets[0].values[BUST] = '36'), 'greater than zero'],
      ['values not object', (b) => (b.data.measurement_sets[0].values = [36]), 'must be an object'],
      ['bad field id key', (b) => (b.data.measurement_sets[0].values.bad = 36), 'invalid field id'],
      ['bad taken_at', (b) => (b.data.measurement_sets[0].taken_at = 'last week'), 'taken_at'],
    ];

    for (const [label, mutate, message] of cases) {
      const backup = mutableBackup();
      mutate(backup);
      expect(() => validateBackup(backup), label).toThrow(message);
    }
  });

  it('rejects duplicate ids and references to missing records', () => {
    const duplicateCustomer = mutableBackup();
    duplicateCustomer.data.customers.push({ ...duplicateCustomer.data.customers[0] });
    expect(() => validateBackup(duplicateCustomer)).toThrow('duplicate customer id');

    const duplicateField = mutableBackup();
    duplicateField.data.fields.push({ ...duplicateField.data.fields[0] });
    expect(() => validateBackup(duplicateField)).toThrow('duplicate field id');

    const duplicateSet = mutableBackup();
    duplicateSet.data.measurement_sets.push({ ...duplicateSet.data.measurement_sets[0] });
    expect(() => validateBackup(duplicateSet)).toThrow('duplicate measurement set id');

    const orphanCustomer = mutableBackup();
    orphanCustomer.data.measurement_sets[0].customer_id = C2;
    expect(() => validateBackup(orphanCustomer)).toThrow('customer that is not in the backup');

    const orphanField = mutableBackup();
    orphanField.data.measurement_sets[0].values[WAIST] = 30;
    expect(() => validateBackup(orphanField)).toThrow('field that is not in the backup');
  });
});

describe('buildBackup', () => {
  it('exports every domain row, including soft-deleted ones, but not drafts', async () => {
    const ada = await createCustomer(customerInput({ name: 'Ada Obi', gender: 'F' }), T1);
    const bola = await createCustomer(customerInput({ name: 'Bola Adeyemi', gender: 'M', phone: '' }), T1);

    await createMeasurementSet(
      { customer_id: ada.id, taken_at: T1, unit: 'in', values: { [BUST]: 36 }, notes: '' },
      T1,
    );
    await createMeasurementSet(
      { customer_id: ada.id, taken_at: T2, unit: 'cm', values: { [BUST]: 92.5 }, notes: '' },
      T2,
    );
    await createMeasurementSet(
      { customer_id: bola.id, taken_at: T1, unit: 'in', values: { [SEED_FIELDS[0].id]: 15 }, notes: '' },
      T1,
    );
    await softDeleteCustomer(bola.id, T3);
    await renameField(BUST, 'full bust', T3);
    const cap = SEED_FIELDS.find((field) => field.gender === 'M' && field.name === 'cap')!;
    await softDeleteField(cap.id, T3);
    const extra = await addField('F', 'knee', T3);
    await saveDraft({
      customer_id: ada.id,
      taken_date: '2026-01-05',
      unit: 'in',
      inputs: { [BUST]: '15.' },
      notes: 'unsaved',
      updated_at: T4,
    });

    const backup = await buildBackup(T5);

    expect(backup).toMatchObject({
      format: 'mg-fit-book-backup',
      version: 1,
      exported_at: T5,
    });
    expect(Object.keys(backup.data).sort()).toEqual(['customers', 'fields', 'measurement_sets']);
    expect(backup.data.customers).toHaveLength(2);
    expect(backup.data.customers.find((customer) => customer.id === bola.id)?.deleted_at).toBe(T3);
    expect(backup.data.fields).toHaveLength(28); // 27 seeds + knee, including soft-deleted cap
    expect(backup.data.fields.find((field) => field.id === BUST)?.name).toBe('full bust');
    expect(backup.data.fields.find((field) => field.id === cap.id)?.deleted_at).toBe(T3);
    expect(backup.data.fields.some((field) => field.id === extra.id)).toBe(true);
    expect(backup.data.measurement_sets).toHaveLength(3);

    expect(backup.data.customers.map((customer) => customer.id)).toEqual(
      backup.data.customers.map((customer) => customer.id).sort(),
    );

    expect(validateBackup(JSON.parse(JSON.stringify(backup)) as unknown)).toEqual(backup);

    expect(countBackup(backup)).toEqual({ customers: 2, fields: 28, measurementSets: 3 });
    expect(countBackup(backup, { liveOnly: true })).toEqual({
      customers: 1,
      fields: 27,
      measurementSets: 3,
    });
  });
});

describe('importBackup: replace', () => {
  it('restores the backup exactly, clears drafts, and can be repeated', async () => {
    const ada = await createCustomer(customerInput({ name: 'Ada Obi' }), T1);
    const bola = await createCustomer(customerInput({ name: 'Bola', gender: 'M' }), T1);
    await createMeasurementSet(
      { customer_id: ada.id, taken_at: T1, unit: 'in', values: { [BUST]: 36 }, notes: 'first' },
      T1,
    );
    await softDeleteCustomer(bola.id, T2);
    await softDeleteField(BUST, T2);
    const backup = await buildBackup(T3);
    const expected = await snapshot();

    // Change local data after the backup was taken.
    await addField('F', 'knee', T4);
    await createCustomer(customerInput({ name: 'New Local' }), T4);
    await saveDraft({
      customer_id: ada.id,
      taken_date: '2026-01-05',
      unit: 'cm',
      inputs: { [BUST]: '90' },
      notes: 'draft',
      updated_at: T4,
    });

    const summary = await importBackup(backup, 'replace');
    expect(summary).toEqual({ written: expected.customers.length + expected.fields.length + expected.sets.length, keptLocal: 0 });
    expect(await snapshot()).toEqual({ ...expected, drafts: [] });
    expect((await listCustomers()).map((customer) => customer.name)).toEqual(['Ada Obi']);
    expect((await listMeasurementSets(ada.id))[0].values[BUST]).toBe(36);
    expect((await listFields('F')).some((field) => field.name === 'knee')).toBe(false);

    // Importing the same backup again is harmless.
    await expect(importBackup(backup, 'replace')).resolves.toEqual(summary);
    expect(await snapshot()).toEqual({ ...expected, drafts: [] });
  });
});

describe('importBackup: merge', () => {
  const localCustomer = (
    id: string,
    name: string,
    updatedAt: string,
    extra: Partial<Customer> = {},
  ): Customer => ({
    id,
    name,
    phone: '',
    gender: 'F',
    notes: '',
    created_at: T1,
    updated_at: updatedAt,
    deleted_at: null,
    ...extra,
  });

  const localField = (
    id: string,
    name: string,
    updatedAt: string,
    extra: Partial<MeasurementField> = {},
  ): MeasurementField => ({
    id,
    name,
    gender: 'F',
    position: 0,
    created_at: T1,
    updated_at: updatedAt,
    deleted_at: null,
    ...extra,
  });

  const localSet = (
    id: string,
    customerId: string,
    value: number,
    updatedAt: string,
  ): MeasurementSet => ({
    id,
    customer_id: customerId,
    taken_at: T2,
    unit: 'in',
    values: { [BUST]: value },
    notes: '',
    created_at: T1,
    updated_at: updatedAt,
    deleted_at: null,
  });

  it('keeps newer local records, applies newer backup records, and adds new ones', async () => {
    await db.customers.bulkPut([
      localCustomer(C1, 'Local New', T4),
      localCustomer(C2, 'Local Old', T1),
      localCustomer(C3, 'Only Local', T1),
      localCustomer(C4, 'Local Live', T1),
      localCustomer('88888888-8888-4888-8888-888888888888', 'Local Tombstone', T4, {
        deleted_at: T4,
      }),
    ]);
    await db.fields.bulkPut([
      localField(BUST, 'local bust', T1),
      localField(WAIST, 'waist', T1, { position: 6 }),
    ]);
    await db.measurement_sets.bulkPut([
      localSet(S1, C2, 30, T1),
      localSet(S_LOCAL_ONLY, C3, 33, T1),
    ]);
    await saveDraft({
      customer_id: C2,
      taken_date: '2026-01-06',
      unit: 'in',
      inputs: { [BUST]: '37.' },
      notes: 'still live',
      updated_at: T4,
    });
    await saveDraft({
      customer_id: C4,
      taken_date: '2026-01-06',
      unit: 'in',
      inputs: { [BUST]: '38' },
      notes: 'customer deleted by backup',
      updated_at: T4,
    });

    const backup: BackupFile = {
      format: 'mg-fit-book-backup',
      version: 1,
      exported_at: T4,
      data: {
        customers: [
          localCustomer(C1, 'Backup Old', T3),
          localCustomer(C2, 'Backup New', T3),
          localCustomer(C4, 'Backup Deleted', T3, { deleted_at: T2 }),
          localCustomer('88888888-8888-4888-8888-888888888888', 'Backup Resurrected', T3),
        ],
        fields: [
          localField(BUST, 'backup bust', T4, { position: 2 }),
          localField(WAIST, 'backup waist (older)', OLD, { position: 6 }),
        ],
        measurement_sets: [
          localSet(S1, C2, 40, T4),
          localSet(S2, C2, 41, T1),
        ],
      },
    };

    const summary = await importBackup(backup, 'merge');

    expect(summary).toEqual({ written: 5, keptLocal: 3 });

    const customers = await db.customers.toArray();
    const customer = (id: string) => customers.find((item) => item.id === id);
    expect(customer(C1)).toMatchObject({ name: 'Local New', updated_at: T4 });
    expect(customer(C2)).toMatchObject({ name: 'Backup New', updated_at: T3 });
    expect(customer(C3)).toMatchObject({ name: 'Only Local' });
    expect(customer(C4)).toMatchObject({
      name: 'Backup Deleted',
      deleted_at: T2,
      updated_at: T3,
    });
    expect(customer('88888888-8888-4888-8888-888888888888')).toMatchObject({
      name: 'Local Tombstone',
      deleted_at: T4,
    });
    expect((await listCustomers()).map((item) => item.id).sort()).toEqual([C1, C2, C3]);

    expect(await db.fields.get(BUST)).toMatchObject({
      name: 'backup bust',
      updated_at: T4,
      position: 2,
    });
    expect(await db.fields.get(WAIST)).toMatchObject({
      name: 'waist',
      updated_at: T1,
    });

    expect(await db.measurement_sets.get(S1)).toMatchObject({
      values: { [BUST]: 40 },
      updated_at: T4,
    });
    expect(await db.measurement_sets.get(S2)).toMatchObject({ values: { [BUST]: 41 } });
    expect(await db.measurement_sets.get(S_LOCAL_ONLY)).toMatchObject({ values: { [BUST]: 33 } });

    // Drafts survive for live customers and are dropped for deleted ones.
    expect((await db.measurement_drafts.get(C2))?.inputs[BUST]).toBe('37.');
    expect(await db.measurement_drafts.get(C4)).toBeUndefined();
  });

  it('is idempotent when the same backup is merged twice', async () => {
    const backup = validBackup();
    await importBackup(backup, 'merge');
    const afterFirst = await snapshot();

    const second = await importBackup(backup, 'merge');

    expect(second).toEqual({ written: 0, keptLocal: 3 });
    expect(await snapshot()).toEqual(afterFirst);
  });

  it('re-validates a backup handed in directly', async () => {
    const broken = mutableBackup();
    broken.data.measurement_sets[0].unit = 'mm';
    await expect(importBackup(broken as BackupFile, 'merge')).rejects.toThrow(BackupValidationError);
    expect(await db.customers.count()).toBe(0);
  });
});

describe('pickNewerRecords', () => {
  const record = (id: string, updated_at: string, name = id) => ({ id, updated_at, name });

  it('picks missing and strictly newer incoming records only', () => {
    const local = [
      record('a', T3, 'local newer'),
      record('b', T1, 'local older'),
      undefined,
    ];
    const incoming = [
      record('a', T2, 'backup older'),
      record('b', T2, 'backup newer'),
      record('c', T1, 'brand new'),
    ];

    const result = pickNewerRecords(local, incoming);
    expect(result.toPut.map((item) => item.name)).toEqual(['backup newer', 'brand new']);
    expect(result.keptLocal).toBe(1);
  });

  it('keeps local on an exact timestamp tie, even if the text differs', () => {
    expect(pickNewerRecords([record('a', T1, 'local')], [record('a', T1, 'backup')])).toEqual({
      toPut: [],
      keptLocal: 1,
    });
  });
});
