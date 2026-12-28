import type { ReactNode } from 'react';

/** Mobile-first page column: full width on a phone, comfortably narrow on desktop. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col bg-bg text-text">
      {children}
    </div>
  );
}

/** Sticky bottom action area that clears the iPhone home indicator. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-20 border-t border-border bg-bg px-4 pt-3 pb-safe-bar">
      {children}
    </div>
  );
}
