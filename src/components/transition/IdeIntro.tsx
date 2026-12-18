'use client';

/**
 * Plays on the workspace after the "hands" transition: the flash the
 * hands made shrinks into an iris that opens onto the IDE.
 */

import { useEffect, useRef, useState } from 'react';
import { OpenwellMark } from '@/components/brand/Logo';

export function IdeIntro() {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let flag: string | null = null;
    try {
      flag = sessionStorage.getItem('ow_entry');
      sessionStorage.removeItem('ow_entry');
    } catch { /* ignore */ }
    if (flag !== 'hands') return;
    setShow(true);
  }, []);

  useEffect(() => {
    if (!show) return;
    let raf = 0;
    const start = performance.now();
    const D = 1100;
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const frame = (now: number) => {
      const t = Math.min(1, (now - start - 150) / D);
      const e = ease(Math.max(0, t));
      const r = e * Math.hypot(window.innerWidth, window.innerHeight) * 0.6;
      const el = ref.current;
      if (el) {
        const m = `radial-gradient(circle at 50% 50%, transparent ${r}px, #000 ${r + 2}px)`;
        el.style.webkitMaskImage = m;
        el.style.maskImage = m;
      }
      if (t < 1) raf = requestAnimationFrame(frame);
      else setShow(false);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [show]);

  if (!show) return null;
  return (
    <div ref={ref} className="pointer-events-none fixed inset-0 z-[400] bg-canvas-2">
      <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 50%, var(--accent-soft), transparent 60%)' }} />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-[ow-fade-in_.2s_ease_both]">
        <OpenwellMark className="w-16 text-ink" glow />
      </div>
    </div>
  );
}
