'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import { OpenwellWordmark } from './Logo';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';

const LINKS = [
  { href: '/app-info', label: 'About' },
  { href: '/how-to-use', label: 'How to use' },
];

/** Header for the secondary pages (About, How to use, …). */
export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="fixed left-0 right-0 top-0 z-50 flex h-20 items-center justify-between border-b border-line bg-canvas/80 px-5 backdrop-blur-md md:px-10">
      <Link href="/" className="text-ink" aria-label="Openwell Labs — home"><OpenwellWordmark /></Link>
      <nav className="hidden items-center gap-1 rounded-full border border-line bg-surface/60 p-1 md:flex">
        {LINKS.map(l => (
          <Link key={l.href} href={l.href}
            className={clsx('rounded-full px-4 py-1.5 font-tech text-[12px] tracking-wide transition-colors', path === l.href ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink')}>
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-3">
        <ThemeSwitcher />
        <Link href="/ide" className="hidden items-center gap-2 rounded-full bg-accent px-4 py-2 font-tech text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-ink transition-transform hover:scale-[1.03] sm:inline-flex">
          Workspace <ArrowRight size={13} />
        </Link>
      </div>
    </header>
  );
}
