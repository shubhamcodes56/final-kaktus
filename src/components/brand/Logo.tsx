'use client';

import clsx from 'clsx';

/** The Openwell circuit-ring mark. Takes the current text colour. */
export function OpenwellMark({ className, spin = false, glow = false }: { className?: string; spin?: boolean; glow?: boolean }) {
  return (
    <span
      aria-hidden
      className={clsx('ow-mark inline-block shrink-0', glow && 'ow-glow', className)}
      style={spin ? { animation: 'ow-spin 18s linear infinite' } : undefined}
    />
  );
}

/** Full lockup: mark + OPENWELL / LABS. Takes the current text colour. */
export function OpenwellLockup({ className }: { className?: string }) {
  return <span role="img" aria-label="Openwell Labs" className={clsx('ow-lockup inline-block', className)} />;
}

/** Text-only OPENWELL / LABS wordmark from the logo. */
export function OpenwellText({ className }: { className?: string }) {
  return <span role="img" aria-label="Openwell Labs" className={clsx('ow-wordmark inline-block', className)} />;
}

/** Compact wordmark for navigation bars. */
export function OpenwellWordmark({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <OpenwellMark className={clsx('w-7', markClassName)} />
      <OpenwellText className="w-[104px]" />
    </span>
  );
}
