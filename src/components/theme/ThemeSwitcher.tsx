'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Moon, Sun, Palette, Check } from 'lucide-react';
import clsx from 'clsx';
import { THEMES, useTheme } from './ThemeProvider';

/** Light/dark toggle plus a palette popover with the three board themes. */
export function ThemeSwitcher({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { theme, setTheme, cycleLightDark } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc); };
  }, [open]);

  const size = compact ? 'h-7 w-7' : 'h-9 w-9';
  const isLight = theme === 'light';

  return (
    <div ref={ref} className={clsx('relative flex items-center gap-1 rounded-full border border-line bg-surface/70 p-1 backdrop-blur-md', className)}>
      <button
        type="button"
        aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
        title={isLight ? 'Dark mode' : 'Light mode'}
        onClick={e => cycleLightDark({ x: e.clientX, y: e.clientY })}
        className={clsx(size, 'relative grid place-items-center rounded-full text-muted transition-colors hover:bg-accent-soft hover:text-ink cursor-pointer')}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={isLight ? 'sun' : 'moon'}
            initial={{ rotate: -90, scale: 0.4, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: 90, scale: 0.4, opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {isLight ? <Sun size={compact ? 14 : 16} /> : <Moon size={compact ? 14 : 16} />}
          </motion.span>
        </AnimatePresence>
      </button>
      <button
        type="button"
        aria-label="Choose a theme"
        aria-expanded={open}
        title="Themes"
        onClick={() => setOpen(v => !v)}
        className={clsx(size, 'grid place-items-center rounded-full transition-colors cursor-pointer', open ? 'bg-accent text-accent-ink' : 'text-muted hover:bg-accent-soft hover:text-ink')}
      >
        <Palette size={compact ? 14 : 16} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="absolute right-0 top-[calc(100%+10px)] z-[200] w-64 rounded-2xl border border-line bg-surface p-2 shadow-2xl"
          >
            <div className="ow-label px-2.5 pb-2 pt-1.5 text-faint">Board finish</div>
            {THEMES.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={e => { setTheme(t.id, { x: e.clientX, y: e.clientY }); setOpen(false); }}
                className={clsx('group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer', theme === t.id ? 'bg-accent-soft' : 'hover:bg-accent-soft')}
              >
                {/* tiny floppy swatch */}
                <span className="relative h-8 w-8 shrink-0 rounded-[5px] border" style={{ background: t.bg, borderColor: t.accent + '66' }}>
                  <span className="absolute left-1.5 right-1.5 top-0 h-2.5 rounded-b-[2px]" style={{ background: t.accent, opacity: 0.85 }} />
                  <span className="absolute bottom-1 left-1.5 right-1.5 h-2 rounded-[2px]" style={{ background: t.ink, opacity: 0.85 }} />
                </span>
                <span className="flex-1">
                  <span className="block font-tech text-[13px] text-ink">{t.name}</span>
                  <span className="block text-[11px] text-muted">{t.tagline}</span>
                </span>
                {theme === t.id && <Check size={14} className="text-accent" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
