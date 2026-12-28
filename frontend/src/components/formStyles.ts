/**
 * Shared form styles. Text is 16px (text-base) so iOS Safari does not zoom
 * the page when an input is focused. Controls are at least 44px tall.
 */
export const inputClass =
  'min-h-11 w-full rounded-xl border border-border bg-bg px-3 py-2 text-base text-text placeholder:text-muted focus:border-accent disabled:opacity-60';

export const textareaClass = `${inputClass} min-h-24 resize-y`;

export const labelClass = 'block text-sm font-semibold text-text';

export const hintClass = 'mt-1 text-sm text-muted';

export const errorClass = 'mt-1 text-sm font-medium text-danger';
