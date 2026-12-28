import { beforeEach, describe, expect, it } from 'vitest';
import {
  createCustomer,
  getCustomer,
  listCustomers,
  softDeleteCustomer,
  updateCustomer,
} from './customers';
import { createMeasurementSet } from './measurementSets';
import { saveDraft } from './drafts';
import { db } from './db';
import { UUID_PATTERN } from '../lib/ids';
import { SEED_FIELDS } from './seedFields';
import { customerInput } from '../test/factories';
import { resetDatabase } from '../test/db';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-01-02T09:00:00.000Z';
const T3 = '2026-01-03T09:00:00.000Z';

beforeEach(async () => {
  await resetDatabase();
});

describe('customers', () => {
  it('creates a customer with a client UUID, trimmed text and timestamps', async () => {
    const customer = await createCustomer(
      customerInput({ name: '  Ada Obi  ', phone: ' 0803 123 4567 ', notes: '  likes lace ' }),
      T1,
    );

    expect(customer.id).toMatch(UUID_PATTERN);
    expect(customer).toMatchObject({
      name: 'Ada Obi',
      phone: '0803 123 4567',
      gender: 'F',
      notes: 'likes lace',
      created_at: T1,
      updated_at: T1,
      deleted_at: null,
    });
    expect(await getCustomer(customer.id)).toEqual(customer);
  });

  it('allows an empty phone and duplicate phone numbers', async () => {
    await createCustomer(customerInput({ name: 'No Phone', phone: '' }), T1);
    await createCustomer(customerInput({ name: 'First Ada', phone: '08031234567' }), T1);
    await createCustomer(customerInput({ name: 'Second Ada', phone: '08031234567' }), T2);

    expect(await listCustomers()).toHaveLength(3);
  });

  it('requires a name', async () => {
    await expect(createCustomer(customerInput({ name: '   ' }), T1)).rejects.toThrow(
      'Name is required.',
    );
  });

  it('lists live customers alphabetically, ignoring case', async () => {
    await createCustomer(customerInput({ name: 'bisi' }), T1);
    await createCustomer(customerInput({ name: 'Ada' }), T1);
    await createCustomer(customerInput({ name: 'Chidi' }), T1);

    expect((await listCustomers()).map((customer) => customer.name)).toEqual([
      'Ada',
      'bisi',
      'Chidi',
    ]);
  });

  it('updates a customer, bumps updated_at and keeps created_at', async () => {
    const created = await createCustomer(customerInput(), T1);
    const updated = await updateCustomer(
      created.id,
      customerInput({ name: 'Ada Nwosu', phone: '', gender: 'M', notes: 'Updated' }),
      T2,
    );

    expect(updated).toMatchObject({
      id: created.id,
      created_at: T1,
      updated_at: T2,
      name: 'Ada Nwosu',
      phone: '',
      gender: 'M',
      notes: 'Updated',
      deleted_at: null,
    });
    expect(await getCustomer(created.id)).toEqual(updated);
  });

  it('refuses to update a missing or deleted customer', async () => {
    await expect(updateCustomer('missing', customerInput(), T2)).rejects.toThrow(
      'Customer not found.',
    );

    const created = await createCustomer(customerInput(), T1);
    await softDeleteCustomer(created.id, T2);
    await expect(updateCustomer(created.id, customerInput(), T3)).rejects.toThrow(
      'Customer not found.',
    );
  });

  it('soft deletes: hidden from reads, draft removed, history and row kept', async () => {
    const customer = await createCustomer(customerInput(), T1);
    const bust = SEED_FIELDS.find((field) => field.gender === 'F' && field.name === 'bust')!;
    const set = await createMeasurementSet(
      {
        customer_id: customer.id,
        taken_at: T1,
        unit: 'in',
        values: { [bust.id]: 36.5 },
        notes: '',
      },
      T1,
    );
    await saveDraft({
      customer_id: customer.id,
      taken_date: '2026-01-01',
      unit: 'cm',
      inputs: { [bust.id]: '9' },
      notes: '',
      updated_at: T2,
    });

    await softDeleteCustomer(customer.id, T3);

    expect(await getCustomer(customer.id)).toBeUndefined();
    expect(await listCustomers()).toEqual([]);
    expect(await db.measurement_drafts.get(customer.id)).toBeUndefined();

    const stored = await db.customers.get(customer.id);
    expect(stored).toMatchObject({ deleted_at: T3, updated_at: T3 });
    expect(await db.measurement_sets.get(set.id)).toEqual(set);
  });

  it('does not allow deleting a customer twice', async () => {
    const customer = await createCustomer(customerInput(), T1);
    await softDeleteCustomer(customer.id, T2);
    await expect(softDeleteCustomer(customer.id, T3)).rejects.toThrow('Customer not found.');
  });

  it('keeps a draft when editing a customer without changing gender', async () => {
    const customer = await createCustomer(customerInput({ gender: 'F' }), T1);
    await saveDraft({
      customer_id: customer.id,
      taken_date: '2026-01-01',
      unit: 'in',
      inputs: {},
      notes: 'half typed',
      updated_at: T1,
    });

    await updateCustomer(customer.id, customerInput({ gender: 'F', name: 'Ada N.' }), T2);
    expect(await db.measurement_drafts.get(customer.id)).toBeDefined();
  });

  it('drops the draft when the customer gender changes', async () => {
    const customer = await createCustomer(customerInput({ gender: 'F' }), T1);
    await saveDraft({
      customer_id: customer.id,
      taken_date: '2026-01-01',
      unit: 'in',
      inputs: {},
      notes: 'typed for female fields',
      updated_at: T1,
    });

    await updateCustomer(customer.id, customerInput({ gender: 'M' }), T2);
    expect(await db.measurement_drafts.get(customer.id)).toBeUndefined();
  });
});
