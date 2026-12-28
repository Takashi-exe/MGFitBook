import type { ReactNode } from 'react';
import { cx } from '../lib/cx';
import { errorClass, hintClass, labelClass } from './formStyles';

interface FormFieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  className?: string;
  children: ReactNode;
}

/** Label + 16px control + optional hint or error, wired together for screen readers. */
export function FormField({ id, label, hint, error, className, children }: FormFieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
      {hint && !error ? <p className={cx(hintClass)}>{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className={errorClass}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
