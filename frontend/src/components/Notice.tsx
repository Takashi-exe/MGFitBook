import type { ReactNode } from 'react';
import { cx } from '../lib/cx';

type NoticeTone = 'info' | 'warning' | 'success' | 'error';

interface NoticeProps {
  tone?: NoticeTone;
  className?: string;
  children: ReactNode;
}

const TONES: Record<NoticeTone, string> = {
  info: 'border-border text-text',
  // Duplicate-phone and gender-change warnings use the accent colour, which is
  // readable as text on surface in both themes (unlike the pale primary lilac).
  warning: 'border-accent text-text',
  success: 'border-accent text-accent',
  error: 'border-danger text-danger',
};

export function Notice({ tone = 'info', className, children }: NoticeProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'rounded-2xl border bg-surface px-4 py-3 text-sm font-medium',
        TONES[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}
