'use client';

/**
 * Full-screen section deck. One section at a time; wheel / keys / swipe
 * slide the next one up from below while the current one is pushed off
 * the top (the mascot stands in the seam and does the pushing).
 * A section whose content is taller than the screen scrolls inside first.
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import { DECK_EVENT, deckEase, type DeckTransitionDetail } from '@/components/mascot/Mascot';

export interface DeckSection {
  id: string;
  label: string;
  content: React.ReactNode;
  /** opaque sections paint their own background (the hero) */
  opaque?: boolean;
}

const DURATION = 1000;

interface DeckApi { index: number; goTo: (i: number) => void; next: () => void; count: number }
const DeckContext = createContext<DeckApi>({ index: 0, goTo: () => {}, next: () => {}, count: 0 });
export const useDeck = () => useContext(DeckContext);

const PanelContext = createContext(false);
export const usePanelActive = () => useContext(PanelContext);

/** Fades/slides its children in each time its section becomes active. */
export function Reveal({ children, delay = 0, y = 28, className, as = 'div' }: { children: React.ReactNode; delay?: number; y?: number; className?: string; as?: 'div' | 'span' | 'li' }) {
  const active = usePanelActive();
  const Comp = motion[as];
  return (
    <Comp
      className={className}
      initial={false}
      animate={active ? { opacity: 1, y: 0, filter: 'blur(0px)' } : { opacity: 0, y, filter: 'blur(6px)' }}
      transition={{ duration: 0.7, delay: active ? 0.35 + delay : 0, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </Comp>
  );
}

export function Deck({ sections, background, onIndexChange, overlay }: {
  sections: DeckSection[];
  background?: (index: number) => React.ReactNode;
  onIndexChange?: (i: number) => void;
  overlay?: React.ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const lockUntil = useRef(0);
  const lastWheel = useRef(0);
  const panelRefs = useRef<Array<HTMLDivElement | null>>([]);
  const indexRef = useRef(0);

  const goTo = useCallback((target: number) => {
    const cur = indexRef.current;
    const i = Math.max(0, Math.min(sections.length - 1, target));
    if (i === cur) return;
    const now = performance.now();
    if (now < lockUntil.current) return;
    lockUntil.current = now + DURATION + 120;
    const detail: DeckTransitionDetail = { dir: i > cur ? 1 : -1, duration: DURATION, start: now };
    window.dispatchEvent(new CustomEvent(DECK_EVENT, { detail }));
    indexRef.current = i;
    setPrev(cur);
    setIndex(i);
    onIndexChange?.(i);
    // reset inner scroll of the arriving panel
    const el = panelRefs.current[i];
    if (el) el.scrollTop = i > cur ? 0 : el.scrollHeight;
  }, [sections.length, onIndexChange]);

  const next = useCallback(() => goTo(indexRef.current + 1), [goTo]);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element)?.closest?.('[data-deck-ignore]')) return;
      const now = performance.now();
      const gap = now - lastWheel.current;
      lastWheel.current = now;
      if (Math.abs(e.deltaY) < 4) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      const panel = panelRefs.current[indexRef.current];
      if (panel) {
        const canScroll = dir > 0
          ? panel.scrollTop + panel.clientHeight < panel.scrollHeight - 2
          : panel.scrollTop > 2;
        if (canScroll) return; // let the section scroll itself first
      }
      e.preventDefault();
      // one slide per gesture: ignore trackpad inertia that follows a slide
      if (now < lockUntil.current || gap < 140) return;
      goTo(indexRef.current + dir);
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); goTo(indexRef.current + 1); }
      if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); goTo(indexRef.current - 1); }
      if (e.key === 'Home') goTo(0);
      if (e.key === 'End') goTo(sections.length - 1);
    };
    let touchY = 0;
    const onTouchStart = (e: TouchEvent) => { touchY = e.touches[0].clientY; };
    const onTouchEnd = (e: TouchEvent) => {
      const dy = touchY - e.changedTouches[0].clientY;
      if (Math.abs(dy) < 60) return;
      const dir = dy > 0 ? 1 : -1;
      const panel = panelRefs.current[indexRef.current];
      if (panel) {
        const canScroll = dir > 0 ? panel.scrollTop + panel.clientHeight < panel.scrollHeight - 2 : panel.scrollTop > 2;
        if (canScroll) return;
      }
      goTo(indexRef.current + dir);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [goTo, sections.length]);

  return (
    <DeckContext.Provider value={{ index, goTo, next, count: sections.length }}>
      <div className="fixed inset-0 overflow-hidden bg-canvas">
        {background && <div className="absolute inset-0">{background(index)}</div>}

        {sections.map((s, i) => {
          const isActive = i === index;
          const isLeaving = i === prev && prev !== index;
          const y = isActive ? '0%' : i < index ? '-100%' : '100%';
          return (
            <motion.div
              key={s.id}
              initial={false}
              animate={{
                y,
                scale: isActive ? 1 : isLeaving ? 0.96 : 1,
                opacity: isActive ? 1 : isLeaving ? 0.35 : 1,
              }}
              transition={{ duration: isActive || isLeaving ? DURATION / 1000 : 0, ease: deckEase }}
              className={clsx('absolute inset-0', s.opaque && 'bg-canvas')}
              style={{ zIndex: isActive ? 2 : isLeaving ? 1 : 0, visibility: isActive || isLeaving ? 'visible' : 'hidden' }}
              aria-hidden={!isActive}
            >
              <div
                ref={el => { panelRefs.current[i] = el; }}
                className="h-full w-full overflow-y-auto overflow-x-hidden scrollbar-none"
              >
                <PanelContext.Provider value={isActive}>{s.content}</PanelContext.Provider>
              </div>
              {/* the seam the mascot pushes */}
              {isActive && i > 0 && <div className="pointer-events-none absolute left-0 right-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent opacity-60" />}
            </motion.div>
          );
        })}

        {/* progress rail */}
        <nav aria-label="Sections" className="fixed right-5 top-1/2 z-40 hidden -translate-y-1/2 flex-col items-end gap-3 md:flex">
          {sections.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => goTo(i)}
              className="group flex items-center gap-3 cursor-pointer"
              aria-label={`Go to ${s.label}`}
              aria-current={i === index}
            >
              <span className={clsx('ow-label transition-all duration-300', i === index ? 'text-ink opacity-0 group-hover:opacity-100' : 'text-faint opacity-0 group-hover:opacity-100')}>{s.label}</span>
              <span className={clsx('block rounded-full transition-all duration-500', i === index ? 'h-6 w-1.5 bg-accent' : 'h-1.5 w-1.5 bg-line-2 group-hover:bg-muted')} />
            </button>
          ))}
        </nav>

        {/* counter */}
        <div className={`fixed bottom-5 left-6 z-40 hidden items-center gap-3 font-tech text-[11px] tracking-[0.25em] text-muted transition-opacity duration-500 md:flex ${index === sections.length - 1 ? "pointer-events-none opacity-0" : ""}`}>
          <span className="text-ink">{String(index + 1).padStart(2, '0')}</span>
          <span className="h-px w-10 bg-line-2" />
          <span>{String(sections.length).padStart(2, '0')}</span>
          <span className="ml-2 uppercase">{sections[index].label}</span>
        </div>

        {overlay}
      </div>
    </DeckContext.Provider>
  );
}
