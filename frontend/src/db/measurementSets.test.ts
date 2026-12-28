import { beforeEach, describe, expect, it } from 'vitest';
import { createCustomer } from './customers';
import {
  applyDraftToForm,
  buildMeasurementPrefill,
  createMeasurementSet,
  getLatestMeasurementSet,
  listMeasurementSets,
  sortSetsNewestFirst,
} from './measurementSets';
import { getDraft, saveDraft } from './drafts';
import { listFields } from './fields';
import { db } from './db';
import { UUID_PATTERN } from '../lib/ids';
import { SEED_FIELDS } from './seedFields';
import { customerInput } from '../test/factories';
import { resetDatabase } from '../test/db';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-01-02T09:00:00.000Z';
const T3 = '2026-01-03T09:00:00.000Z';
const T4 = '2026-01-04T09:00:00.000Z';

const femaleField = (name: string) =>
  SEED_FIELDS.find((field) => field.gender === 'F' && field.name === name)!;

beforeEach(async () => {
  await resetDatabase();
});

describe('createMeasurementSet', () => {
  it('stores numbers as entered, with their unit, notes and timestamps', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');
    const waist = femaleField('waist');

    const set = await createMeasurementSet(
      {
        customer_id: customer.id,
        taken_at: '2026-01-05T10:00:00.000Z',
        unit: 'cm',
        values: { [bust.id]: 91.25, [waist.id]: 76 },
        notes: '  after lunch  ',
      },
      T2,
    );

    expect(set).toMatchObject({
      customer_id: customer.id,
      taken_at: '2026-01-05T10:00:00.000Z',
      unit: 'cm',
      values: { [bust.id]: 91.25, [waist.id]: 76 },
      notes: 'after lunch',
      created_at: T2,
      updated_at: T2,
      deleted_at: null,
    });
    expect(set.id).toMatch(UUID_PATTERN);
    expect(await db.measurement_sets.get(set.id)).toEqual(set);
  });

  it('defaults are left to the form: unit "in" is accepted like "cm"', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');
    const set = await createMeasurementSet(
      {
        customer_id: customer.id,
        taken_at: T1,
        unit: 'in',
        values: { [bust.id]: 36 },
        notes: '',
      },
      T1,
    );
    expect(set.unit).toBe('in');
  });

  it('requires at least one measurement, all positive and finite', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');
    const base = {
      customer_id: customer.id,
      taken_at: T1,
      unit: 'in' as const,
      notes: '',
    };

    await expect(createMeasurementSet({ ...base, values: {} }, T1)).rejects.toThrow(
      'Enter at least one measurement.',
    );
    await expect(createMeasurementSet({ ...base, values: { [bust.id]: 0 } }, T1)).rejects.toThrow(
      'Measurements must be numbers greater than zero.',
    );
    await expect(createMeasurementSet({ ...base, values: { [bust.id]: -4 } }, T1)).rejects.toThrow(
      'Measurements must be numbers greater than zero.',
    );
    await expect(
      createMeasurementSet({ ...base, values: { [bust.id]: Number.NaN } }, T1),
    ).rejects.toThrow('Measurements must be numbers greater than zero.');
    expect(await db.measurement_sets.count()).toBe(0);
  });

  it('rejects an invalid unit or date and a missing or deleted customer', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');
    const valid = {
      customer_id: customer.id,
      taken_at: T1,
      unit: 'cm' as const,
      values: { [bust.id]: 90 },
      notes: '',
    };

    await expect(createMeasurementSet({ ...valid, unit: 'mm' as never }, T1)).rejects.toThrow(
      'Choose inches or centimetres.',
    );
    await expect(createMeasurementSet({ ...valid, taken_at: 'not a date' }, T1)).rejects.toThrow(
      'Enter a valid date.',
    );
    await expect(
      createMeasurementSet({ ...valid, customer_id: 'missing' }, T1),
    ).rejects.toThrow('Customer not found.');
  });

  it('never overwrites history: each save is a brand-new set', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');

    const first = await createMeasurementSet(
      { customer_id: customer.id, taken_at: T1, unit: 'in', values: { [bust.id]: 36 }, notes: 'first' },
      T1,
    );
    const second = await createMeasurementSet(
      { customer_id: customer.id, taken_at: T2, unit: 'in', values: { [bust.id]: 37.5 }, notes: 'second' },
      T2,
    );

    expect(second.id).not.toBe(first.id);
    expect(await db.measurement_sets.get(first.id)).toEqual(first);
    expect(await db.measurement_sets.count()).toBe(2);
    expect((await listMeasurementSets(customer.id)).map((set) => set.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  it('clears the customer draft in the same save and leaves other drafts alone', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const other = await createCustomer(customerInput({ name: 'Bola' }), T1);
    const bust = femaleField('bust');

    await saveDraft({
      customer_id: customer.id,
      taken_date: '2026-01-01',
      unit: 'in',
      inputs: { [bust.id]: '36' },
      notes: '',
      updated_at: T1,
    });
    await saveDraft({
      customer_id: other.id,
      taken_date: '2026-01-01',
      unit: 'in',
      inputs: { [bust.id]: '40' },
      notes: '',
      updated_at: T1,
    });

    await createMeasurementSet(
      { customer_id: customer.id, taken_at: T1, unit: 'in', values: { [bust.id]: 36 }, notes: '' },
      T2,
    );

    expect(await getDraft(customer.id)).toBeUndefined();
    expect((await getDraft(other.id))?.inputs[bust.id]).toBe('40');
  });
});

describe('ordering and latest set', () => {
  it('sorts by taken_at newest first, then creation time for same-day sets', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');
    const make = (taken_at: string, createdAt: string, value: number) =>
      createMeasurementSet(
        { customer_id: customer.id, taken_at, unit: 'in', values: { [bust.id]: value }, notes: '' },
        createdAt,
      );

    const day2 = await make('2026-01-03T12:00:00.000Z', T1, 36);
    const day1 = await make('2026-01-02T12:00:00.000Z', T2, 35);
    const day3Morning = await make('2026-01-04T09:00:00.000Z', T3, 37);
    const day3Evening = await make('2026-01-04T18:00:00.000Z', T4, 38);

    expect((await listMeasurementSets(customer.id)).map((set) => set.id)).toEqual([
      day3Evening.id,
      day3Morning.id,
      day2.id,
      day1.id,
    ]);
    expect((await getLatestMeasurementSet(customer.id))?.id).toBe(day3Evening.id);
  });

  it('uses created_at as the tie-breaker within the same taken_at', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = femaleField('bust');
    const taken = '2026-01-05T12:00:00.000Z';
    const first = await createMeasurementSet(
      { customer_id: customer.id, taken_at: taken, unit: 'in', values: { [bust.id]: 36 }, notes: '' },
      T1,
    );
    const second = await createMeasurementSet(
      { customer_id: customer.id, taken_at: taken, unit: 'in', values: { [bust.id]: 37 }, notes: '' },
      T2,
    );

    expect((await listMeasurementSets(customer.id)).map((set) => set.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  it('sorts arbitrary sets without mutating the input', () => {
    const input = [
      { id: 'a', taken_at: T1, created_at: T1 },
      { id: 'b', taken_at: T2, created_at: T1 },
      { id: 'c', taken_at: T2, created_at: T3 },
    ];
    expect(sortSetsNewestFirst(input).map((set) => set.id)).toEqual(['c', 'b', 'a']);
    expect(input.map((set) => set.id)).toEqual(['a', 'b', 'c']);
  });

  it('returns undefined when a customer has no measurements', async () => {
    const customer = await createCustomer(customerInput(), T1);
    expect(await getLatestMeasurementSet(customer.id)).toBeUndefined();
    expect(await listMeasurementSets(customer.id)).toEqual([]);
  });
});

describe('buildMeasurementPrefill', () => {
  it('starts from the latest set, limited to live fields, using its unit', async () => {
    const liveFields = await listFields('F');
    const bust = femaleField('bust');
    const waist = femaleField('waist');
    const shoulder = femaleField('shoulder');
    const liveWaist = liveFields.find((field) => field.id === waist.id)!;
    const latest = {
      id: 'set-1',
      customer_id: 'customer-1',
      taken_at: T1,
      unit: 'cm' as const,
      // A saved value for a field that is no longer on the form (e.g. deleted).
      values: { [bust.id]: 91.25, [waist.id]: 76, 'deleted-field-id': 40 },
      notes: 'ignored',
      created_at: T1,
      updated_at: T1,
      deleted_at: null,
    };

    const form = buildMeasurementPrefill(liveFields, latest, '2026-01-10');

    expect(form.taken_date).toBe('2026-01-10');
    expect(form.unit).toBe('cm');
    expect(form.notes).toBe('');
    expect(form.inputs[bust.id]).toBe('91.25');
    expect(form.inputs[liveWaist.id]).toBe('76');
    expect(form.inputs[shoulder.id]).toBe('');
    expect(form.inputs['deleted-field-id']).toBeUndefined();
    expect(Object.keys(form.inputs)).toHaveLength(liveFields.length);
  });

  it('defaults to inches when there is no latest set', async () => {
    const liveFields = await listFields('M');
    const form = buildMeasurementPrefill(liveFields, undefined, '2026-01-10');

    expect(form.unit).toBe('in');
    expect(Object.values(form.inputs)).toEqual(liveFields.map(() => ''));
  });

  it('ignores values from another gender and falls back to inches', async () => {
    // Customer changed from F to M: latest set holds female field IDs only.
    const maleFields = await listFields('M');
    const femaleSet = {
      id: 'set-f',
      customer_id: 'customer-1',
      taken_at: T1,
      unit: 'cm' as const,
      values: { [femaleField('bust').id]: 91 },
      notes: '',
      created_at: T1,
      updated_at: T1,
      deleted_at: null,
    };

    const form = buildMeasurementPrefill(maleFields, femaleSet, '2026-01-10');
    expect(form.unit).toBe('in');
    expect(Object.values(form.inputs)).toEqual(maleFields.map(() => ''));
  });
});

describe('applyDraftToForm', () => {
  it('restores raw text, unit, date and notes, keeping new fields blank', async () => {
    const liveFields = await listFields('F');
    const [first, second] = liveFields;
    const draft = {
      customer_id: 'customer-1',
      taken_date: '2026-01-07',
      unit: 'cm' as const,
      inputs: { [first.id]: '15.', [second.id]: '36.5', 'deleted-field-id': '99' },
      notes: 'half-finished',
      updated_at: T2,
    };

    const form = applyDraftToForm(draft, liveFields);
    expect(form).toEqual({
      taken_date: '2026-01-07',
      unit: 'cm',
      inputs: Object.fromEntries(
        liveFields.map((field) => [
          field.id,
          field.id === first.id ? '15.' : field.id === second.id ? '36.5' : '',
        ]),
      ),
      notes: 'half-finished',
    });
  });
});
