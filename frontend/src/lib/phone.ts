/** Digits only, for searching and comparing phone numbers. */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Nigerian numbers are often written as 0803… or +234803…
 * Both forms become 0803… so they compare as the same number.
 */
export function canonicalPhone(value: string): string {
  const digits = phoneDigits(value);
  if (digits.startsWith('234') && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  return digits;
}

/** True when both numbers are present and represent the same phone number. */
export function phonesMatch(a: string, b: string): boolean {
  const left = canonicalPhone(a);
  const right = canonicalPhone(b);
  return left !== '' && left === right;
}
