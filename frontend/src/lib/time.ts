export function nowIso(): string {
  return new Date().toISOString();
}

/** A YYYY-MM-DD string in the device's local timezone (for <input type="date">). */
export function localDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Turn a date picked in the form into a taken_at timestamp.
 * Today keeps the current time; other days use local noon so the calendar
 * date stays the same when converted to UTC and back.
 */
export function takenAtFromDate(dateString: string, now: Date = new Date()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) throw new Error('Enter a valid date.');

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const chosen = new Date(year, month - 1, day, 12, 0, 0, 0);

  if (
    chosen.getFullYear() !== year ||
    chosen.getMonth() !== month - 1 ||
    chosen.getDate() !== day
  ) {
    throw new Error('Enter a valid date.');
  }

  if (dateString === localDateString(now)) {
    return now.toISOString();
  }

  return chosen.toISOString();
}

export function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

/** Human-friendly date for the UI, e.g. "5 Jan 2026". */
export function formatDisplayDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
