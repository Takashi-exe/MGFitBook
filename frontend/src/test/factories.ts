import type { CustomerInput } from '../db/customers';

export function customerInput(overrides: Partial<CustomerInput> = {}): CustomerInput {
  return {
    name: 'Ada Obi',
    phone: '08031234567',
    gender: 'F',
    notes: '',
    ...overrides,
  };
}
