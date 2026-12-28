export type ParsedMeasurement =
  | { kind: 'blank' }
  | { kind: 'valid'; value: number }
  | { kind: 'invalid' };

/**
 * Parse what the designer typed. Only plain positive decimals are accepted:
 * "15", "15.25". Commas, exponents and negative numbers are rejected.
 * The number is stored as entered — never converted or rounded.
 */
export function parseMeasurementInput(raw: string): ParsedMeasurement {
  const text = raw.trim();
  if (text === '') return { kind: 'blank' };
  if (!/^\d+(\.\d+)?$/.test(text)) return { kind: 'invalid' };

  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return { kind: 'invalid' };

  return { kind: 'valid', value };
}

/** Turn a stored number back into text for pre-filling an input. */
export function formatNumberForInput(value: number): string {
  return String(value);
}
