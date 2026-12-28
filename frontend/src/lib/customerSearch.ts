import type { Customer } from '../db/types';
import { canonicalPhone, phoneDigits, phonesMatch } from './phone';

type SearchableCustomer = Pick<Customer, 'name' | 'phone'>;

export function customerMatchesQuery(customer: SearchableCustomer, query: string): boolean {
  const text = query.trim();
  if (text === '') return true;

  if (customer.name.toLowerCase().includes(text.toLowerCase())) {
    return true;
  }

  const queryDigits = phoneDigits(text);
  if (queryDigits === '') return false;

  // Let a search for "+234 803…" find "0803…" and the other way round,
  // even when the user has only typed part of the number.
  const variants = new Set<string>([queryDigits]);
  if (queryDigits.startsWith('234')) variants.add(`0${queryDigits.slice(3)}`);
  if (queryDigits.startsWith('0')) variants.add(`234${queryDigits.slice(1)}`);

  const phoneForms = [phoneDigits(customer.phone), canonicalPhone(customer.phone)];
  return phoneForms.some((form) => Array.from(variants).some((variant) => form.includes(variant)));
}

export function searchCustomers<T extends SearchableCustomer>(
  customers: readonly T[],
  query: string,
): T[] {
  if (query.trim() === '') return [...customers];
  return customers.filter((customer) => customerMatchesQuery(customer, query));
}

/**
 * Customers (other than excludeId) whose phone matches the given one.
 * Callers pass the live customer list, so deleted customers never warn.
 */
export function findDuplicatePhones<T extends Pick<Customer, 'id' | 'name' | 'phone'>>(
  customers: readonly T[],
  phone: string,
  excludeId?: string,
): T[] {
  if (canonicalPhone(phone) === '') return [];
  return customers.filter(
    (customer) => customer.id !== excludeId && phonesMatch(customer.phone, phone),
  );
}
