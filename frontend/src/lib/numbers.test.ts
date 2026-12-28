import { describe, expect, it } from 'vitest';
import { formatNumberForInput, parseMeasurementInput } from './numbers';

describe('parseMeasurementInput', () => {
  it('treats empty or whitespace-only input as blank', () => {
    expect(parseMeasurementInput('')).toEqual({ kind: 'blank' });
    expect(parseMeasurementInput('   ')).toEqual({ kind: 'blank' });
  });

  it('accepts whole numbers and decimals, as entered', () => {
    expect(parseMeasurementInput('15')).toEqual({ kind: 'valid', value: 15 });
    expect(parseMeasurementInput('15.25')).toEqual({ kind: 'valid', value: 15.25 });
    expect(parseMeasurementInput(' 7.5 ')).toEqual({ kind: 'valid', value: 7.5 });
    expect(parseMeasurementInput('0.5')).toEqual({ kind: 'valid', value: 0.5 });
  });

  it('rejects zero, negatives, commas, exponents and partial text', () => {
    for (const raw of ['0', '0.0', '-3', '15,25', '1e2', 'abc', '15.', '.5', '12 5']) {
      expect(parseMeasurementInput(raw), raw).toEqual({ kind: 'invalid' });
    }
  });
});

describe('formatNumberForInput', () => {
  it('turns stored numbers back into plain input text', () => {
    expect(formatNumberForInput(15.25)).toBe('15.25');
    expect(formatNumberForInput(32)).toBe('32');
  });
});
