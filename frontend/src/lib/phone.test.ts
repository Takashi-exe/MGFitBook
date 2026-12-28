import { describe, expect, it } from 'vitest';
import {
  canonicalPhone,
  phoneDigits,
  phonesMatch,
} from './phone';
import { customerMatchesQuery, findDuplicatePhones, searchCustomers } from './customerSearch';

describe('phone helpers', () => {
  it('keeps digits only', () => {
    expect(phoneDigits('+234 803-123-4567')).toBe('2348031234567');
    expect(phoneDigits('no digits')).toBe('');
  });

  it('treats local and +234 forms as the same Nigerian number', () => {
    expect(canonicalPhone('+234 803 123 4567')).toBe('08031234567');
    expect(canonicalPhone('2348031234567')).toBe('08031234567');
    expect(canonicalPhone('0803 123 4567')).toBe('08031234567');
    expect(canonicalPhone('0803 123 4567')).not.toBe(canonicalPhone('0803 123 4568'));
  });

  it('never matches empty numbers', () => {
    expect(phonesMatch('', '')).toBe(false);
    expect(phonesMatch('   ', '+234')).toBe(false);
    expect(phonesMatch('08031234567', '+2348031234567')).toBe(true);
  });
});

describe('customer search', () => {
  const ada = { id: 'a', name: 'Ada Obi', phone: '08031234567' };
  const bola = { id: 'b', name: 'Bola Adeyemi', phone: '+234 809 555 0100' };
  const noPhone = { id: 'c', name: 'Chidi Eze', phone: '' };

  it('matches names case-insensitively', () => {
    expect(customerMatchesQuery(ada, 'ada')).toBe(true);
    expect(customerMatchesQuery(ada, 'OBI')).toBe(true);
    expect(customerMatchesQuery(ada, 'bola')).toBe(false);
  });

  it('matches phone numbers regardless of spaces or country code', () => {
    expect(customerMatchesQuery(ada, '0803')).toBe(true);
    expect(customerMatchesQuery(ada, '803 123')).toBe(true);
    expect(customerMatchesQuery(ada, '+234 803 123 4567')).toBe(true);
    expect(customerMatchesQuery(bola, '0809 555')).toBe(true);
    expect(customerMatchesQuery(bola, '234809')).toBe(true);
    expect(customerMatchesQuery(noPhone, '0803')).toBe(false);
  });

  it('returns everyone for an empty query', () => {
    expect(searchCustomers([ada, bola, noPhone], '   ')).toHaveLength(3);
    expect(searchCustomers([ada, bola, noPhone], 'ada')).toEqual([ada]);
  });
});

describe('findDuplicatePhones', () => {
  const customers = [
    { id: 'a', name: 'Ada Obi', phone: '08031234567' },
    { id: 'b', name: 'Ada Two', phone: '+2348031234567' },
    { id: 'c', name: 'Bola', phone: '' },
  ];

  it('finds every live customer with the same number', () => {
    expect(findDuplicatePhones(customers, '+234 803 123 4567').map((c) => c.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('can exclude the customer being edited', () => {
    expect(findDuplicatePhones(customers, '08031234567', 'a').map((c) => c.id)).toEqual(['b']);
  });

  it('does not warn for blank phones', () => {
    expect(findDuplicatePhones(customers, '')).toEqual([]);
    expect(findDuplicatePhones([customers[2]], '')).toEqual([]);
  });
});
