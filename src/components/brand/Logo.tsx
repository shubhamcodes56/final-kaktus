'use client';

import clsx from 'clsx';

/** The Openwell circuit-ring mark. Adapts to current text colour cleanly. */
export function OpenwellMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={clsx('ow-mark inline-block shrink-0', className)}
    />
  );
}
