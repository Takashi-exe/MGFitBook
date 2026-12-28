import { cx } from '../lib/cx';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  /** Accessible name for the group, e.g. "Theme" or "Gender". */
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

/**
 * Two- or three-way choice rendered as large tap targets.
 * Selected option: lilac button with dark text (AA in both themes).
 */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-1 rounded-2xl border border-border bg-surface p-1"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cx(
              'min-h-11 flex-1 rounded-xl px-2 text-base font-semibold transition disabled:opacity-50',
              selected
                ? 'bg-primary text-on-primary'
                : 'text-text active:bg-bg',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
