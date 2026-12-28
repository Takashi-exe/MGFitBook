import { describe, expect, it } from 'vitest';
import { createId, UUID_PATTERN } from './ids';

describe('createId', () => {
  it('returns a valid UUID v4', () => {
    const id = createId();
    expect(id).toMatch(UUID_PATTERN);
    expect(id[14]).toBe('4');
  });

  it('returns different ids each time', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createId()));
    expect(ids.size).toBe(50);
  });
});
