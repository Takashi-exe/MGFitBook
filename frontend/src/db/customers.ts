import { db } from './db';
import { enqueueChange } from './outbox';
import type { Customer, Gender } from './types';
import { createId } from '../lib/ids';
import { nowIso } from '../lib/time';

export interface CustomerInput {
  name: string;
  phone: string;
  gender: Gender;
  notes: string;
}

function cleanCustomerInput(input: CustomerInput): CustomerInput {
  const name = input.name.trim();
  if (name === '') throw new Error('Name is required.');
  if (input.gender !== 'M' && input.gender !== 'F') throw new Error('Choose a gender.');

  return {
    name,
    // Phone is optional and deliberately NOT unique — duplicates only warn in the UI.
    phone: input.phone.trim(),
    gender: input.gender,
    notes: input.notes.trim(),
  };
}

function sortCustomers(customers: Customer[]): Customer[] {
  return [...customers].sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  );
}

/** Live customers, alphabetically by name. */
export async function listCustomers(): Promise<Customer[]> {
  const all = await db.customers.toArray();
  return sortCustomers(all.filter((customer) => customer.deleted_at === null));
}

/** A live customer by id; undefined if missing or soft-deleted. */
export async function getCustomer(id: string): Promise<Customer | undefined> {
  const customer = await db.customers.get(id);
  return customer && customer.deleted_at === null ? customer : undefined;
}

export async function createCustomer(
  input: CustomerInput,
  at: string = nowIso(),
): Promise<Customer> {
  const clean = cleanCustomerInput(input);
  const customer: Customer = {
    id: createId(),
    ...clean,
    created_at: at,
    updated_at: at,
    deleted_at: null,
  };
  await db.transaction('rw', db.customers, db.outbox, async () => {
    await db.customers.add(customer);
    await enqueueChange('customers', customer.id, customer.updated_at);
  });
  return customer;
}

export async function updateCustomer(
  id: string,
  input: CustomerInput,
  at: string = nowIso(),
): Promise<Customer> {
  const clean = cleanCustomerInput(input);

  return db.transaction('rw', db.customers, db.measurement_drafts, db.outbox, async () => {
    const existing = await db.customers.get(id);
    if (!existing || existing.deleted_at !== null) {
      throw new Error('Customer not found.');
    }

    const updated: Customer = { ...existing, ...clean, updated_at: at };
    await db.customers.put(updated);
    await enqueueChange('customers', updated.id, updated.updated_at);

    // A draft belongs to the old gender's fields; it cannot carry over.
    if (existing.gender !== updated.gender) {
      await db.measurement_drafts.delete(id);
    }

    return updated;
  });
}

/**
 * Soft delete: the row stays in IndexedDB (and backups) with deleted_at set.
 * Measurement history is kept; the customer and their draft are hidden.
 */
export async function softDeleteCustomer(id: string, at: string = nowIso()): Promise<void> {
  await db.transaction('rw', db.customers, db.measurement_drafts, db.outbox, async () => {
    const existing = await db.customers.get(id);
    if (!existing || existing.deleted_at !== null) {
      throw new Error('Customer not found.');
    }

    const deleted: Customer = { ...existing, deleted_at: at, updated_at: at };
    await db.customers.put(deleted);
    await enqueueChange('customers', deleted.id, deleted.updated_at);
    await db.measurement_drafts.delete(id);
  });
}
