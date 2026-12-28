import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cx } from '../lib/cx';
import { ChevronLeftIcon } from './icons';

interface PageHeaderProps {
  title: string;
  /** Where the back button goes. Omit on top-level pages. */
  backTo?: string;
  backLabel?: string;
  eyebrow?: string;
  action?: ReactNode;
}

export function PageHeader({
  title,
  backTo,
  backLabel = 'Back',
  eyebrow,
  action,
}: PageHeaderProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-bg pt-safe">
      <div className="flex min-h-14 items-center gap-2 px-4 py-2">
        {backTo ? (
          <Link
            to={backTo}
            aria-label={backLabel}
            title={backLabel}
            className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text active:bg-surface"
          >
            <ChevronLeftIcon className="h-6 w-6" />
          </Link>
        ) : null}

        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <p className="truncate text-sm font-semibold text-accent">{eyebrow}</p>
          ) : null}
          <h1
            className={cx(
              'break-words font-semibold leading-tight tracking-tight text-text',
              eyebrow ? 'text-xl' : 'text-2xl',
            )}
          >
            {title}
          </h1>
        </div>

        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </header>
  );
}
