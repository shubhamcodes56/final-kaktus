'use client';

/**
 * Theme picker: translucent, holographic 3.5" floppies fanned around one
 * vertical axis, slowly turning. Drag to spin, click a disk to load
 * that finish — it swings to the front and the site re-skins.
 */

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { THEMES, useTheme, type ThemeMeta } from '@/components/theme/ThemeProvider';

const STEP = 360 / THEMES.length;

function Floppy({ t, active }: { t: ThemeMeta; active: boolean }) {
  return (
    <div
      className={clsx('ow-floppy absolute inset-0 rounded-[10px] transition-shadow duration-500', active && 'is-active')}
      style={{
        // translucent case tinted with the theme
        background: `linear-gradient(160deg, ${t.bg}e6 0%, ${t.bg}b3 55%, ${t.bg}d9 100%)`,
        border: `1px solid ${t.accent}66`,
        boxShadow: active ? `0 0 0 1px ${t.accent}, 0 30px 80px -20px ${t.accent}aa` : `0 20px 50px -25px #000`,
      }}
    >
      {/* the magnetic disk seen through the case */}
      <div
        className="absolute left-1/2 top-[44%] h-[150px] w-[150px] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ background: `radial-gradient(circle, ${t.ink}22 0 18%, transparent 19%), conic-gradient(from 30deg, ${t.accent}55, ${t.ink}22, ${t.accent}88, ${t.ink}11, ${t.accent}55)` }}
      />
      <div className="absolute left-1/2 top-[44%] h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border" style={{ borderColor: `${t.ink}55`, background: `${t.bg}cc` }}>
        <div className="absolute left-[55%] top-[30%] h-2.5 w-1.5 rounded-[1px]" style={{ background: t.ink, opacity: 0.6 }} />
      </div>
      {/* metal shutter */}
      <div className="absolute left-[22%] right-[22%] top-0 h-[34%] rounded-b-[4px]" style={{ background: `linear-gradient(90deg, ${t.ink}30, ${t.ink}65 40%, ${t.ink}30)`, borderBottom: `1px solid ${t.ink}55` }}>
        <div className="absolute right-[18%] top-[18%] h-[58%] w-[22%] rounded-[2px]" style={{ background: t.bg }} />
      </div>
      {/* write-protect notch */}
      <div className="absolute right-2.5 top-3 h-3 w-3 rounded-[2px] border" style={{ borderColor: `${t.ink}55` }} />
      <div className="absolute left-2.5 top-3 h-3 w-3 rounded-[2px]" style={{ background: `${t.ink}33` }} />
      {/* label */}
      <div className="absolute bottom-3 left-4 right-4 h-[30%] rounded-[4px] px-3 py-2" style={{ background: t.ink, color: t.bg }}>
        <div className="flex gap-1">
          {[t.accent, t.bg, t.accent].map((c, i) => <span key={i} className="h-1 flex-1 rounded-full" style={{ background: c, opacity: i === 1 ? 0.35 : 1 }} />)}
        </div>
        <div className="mt-2 font-tech text-[15px] font-semibold uppercase leading-none tracking-[0.12em]">{t.name}</div>
        <div className="mt-1 font-mono text-[9.5px] opacity-70">{t.tagline} · 1.44MB</div>
      </div>
      {/* holographic sheen */}
      <div className="ow-holo pointer-events-none absolute inset-0 rounded-[10px]" />
    </div>
  );
}


export function FloppyCarousel({ compact = false, scale = 0.44 }: { compact?: boolean; scale?: number }) {
  const { theme, setTheme } = useTheme();
  const ringRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const anim = useRef({ angle: 0, target: null as number | null, drag: null as null | { x: number; a: number; moved: boolean }, vel: 0 });
  const [front, setFront] = useState(0);
  const dragged = useRef(false);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const s = anim.current;
      if (s.drag) {
        // handled by pointer
      } else if (s.target !== null) {
        const diff = s.target - s.angle;
        s.angle += diff * 0.09;
        if (Math.abs(diff) < 0.05) { s.angle = s.target; s.target = null; }
      } else {
        s.angle += s.vel;
        s.vel *= 0.95;
        if (!hover) s.angle -= 0.12;
      }
      if (ringRef.current) ringRef.current.style.transform = `translateX(${compact ? 0 : -115}px) translateZ(-60px) rotateX(-10deg) rotateY(${s.angle}deg)`;
      const idx = ((Math.round(-s.angle / STEP) % THEMES.length) + THEMES.length) % THEMES.length;
      setFront(f => (f === idx ? f : idx));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hover, compact]);

  const bringToFront = (i: number) => {
    const s = anim.current;
    const base = -i * STEP;
    // shortest way round
    const turns = Math.round((s.angle - base) / 360);
    s.target = base + turns * 360;
  };

  const choose = (i: number, e: React.MouseEvent) => {
    bringToFront(i);
    setTheme(THEMES[i].id, { x: e.clientX, y: e.clientY });
  };

  const current = THEMES.find(t => t.id === theme) ?? THEMES[0];

  const stage = (
      <div
        className={clsx('relative select-none touch-none cursor-grab active:cursor-grabbing', compact ? 'h-[330px] w-[520px]' : 'h-[360px] w-full max-w-[760px]')}
        style={{ perspective: '1100px' }}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => { setHover(false); anim.current.drag = null; }}
        onPointerDown={e => { anim.current.drag = { x: e.clientX, a: anim.current.angle, moved: false }; anim.current.target = null; }}
        onPointerMove={e => {
          const d = anim.current.drag;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (Math.abs(dx) > 4) d.moved = true;
          const prev = anim.current.angle;
          anim.current.angle = d.a + dx * 0.35;
          anim.current.vel = anim.current.angle - prev;
        }}
        onPointerUp={() => { dragged.current = !!anim.current.drag?.moved; anim.current.drag = null; }}
        data-mascot="happy"
      >
        {/* the axle */}
        <div ref={ringRef} className="absolute inset-0" style={{ transformStyle: 'preserve-3d' }}>
          <div className="absolute left-1/2 top-1/2 -mt-[150px] -ml-[1.5px] h-[300px] w-[3px] rounded-full" style={{ background: 'linear-gradient(var(--line-2), var(--accent), var(--line-2))', boxShadow: '0 0 12px var(--glow)' }} />
          {THEMES.map((t, i) => (
            <button
              key={t.id}
              type="button"
              aria-label={`Use the ${t.name} theme`}
              onClick={e => { if (!dragged.current) choose(i, e); dragged.current = false; }}
              className="absolute left-1/2 top-1/2 -mt-[116px] h-[232px] w-[220px] cursor-pointer"
              style={{ transform: `rotateY(${i * STEP}deg) translateX(10px)`, transformOrigin: '0 50%', transformStyle: 'preserve-3d' }}
            >
              <Floppy t={t} active={theme === t.id} />
            </button>
          ))}
        </div>
        {/* floor reflection */}
        <div className="pointer-events-none absolute bottom-0 left-1/2 h-16 w-[70%] -translate-x-1/2 rounded-[50%]" style={{ background: 'radial-gradient(ellipse, var(--accent-soft), transparent 70%)' }} />
      </div>
  );

  if (compact) {
    return (
      <div className="flex flex-col items-center">
        <div className="relative" style={{ width: 520 * scale, height: 330 * scale }}>
          <div className="absolute left-0 top-0" style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}>{stage}</div>
        </div>
        <div className="-mt-1 flex items-center gap-2">
          <span className="ow-label text-faint">Finish</span>
          <span className="font-tech text-[12px] text-ink">{current.name}</span>
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          {THEMES.map((t, i) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              aria-label={`Use the ${t.name} theme`}
              onClick={e => choose(i, e)}
              className={clsx('h-3.5 w-3.5 rounded-full border transition-transform hover:scale-125 cursor-pointer', theme === t.id ? 'border-ink ring-2 ring-accent/50' : 'border-line-2')}
              style={{ background: `linear-gradient(135deg, ${t.bg} 50%, ${t.accent} 50%)` }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      {stage}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {THEMES.map((t, i) => (
          <button
            key={t.id}
            type="button"
            onClick={e => choose(i, e)}
            className={clsx('flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-tech text-[12px] tracking-wide transition-all cursor-pointer',
              theme === t.id ? 'border-accent bg-accent text-accent-ink' : front === i ? 'border-line-2 text-ink' : 'border-line text-muted hover:border-line-2 hover:text-ink')}
          >
            <span className="h-2.5 w-2.5 rounded-full border border-white/30" style={{ background: t.accent }} />
            {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}
