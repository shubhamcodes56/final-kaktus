'use client';

/**
 * Hero background: a PCB whose traces radiate out of the Openwell "well"
 * in the middle (after the silver board in the background video).
 * Light pulses run along the traces, and a soft spotlight follows the
 * cursor and makes the copper under it glow.
 */

import { memo, useEffect, useMemo, useRef } from 'react';

const VW = 1600;
const VH = 1000;
const CX = VW / 2;
const CY = VH / 2;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Trace { d: string; end: [number, number]; pulse: boolean; dur: number; delay: number }
interface Part { x: number; y: number; w: number; h: number; r: number; kind: 'chip' | 'smd' }

function buildBoard() {
  const rand = rng(20261213);
  const traces: Trace[] = [];
  const dirs = 18;
  for (let i = 0; i < dirs; i++) {
    const theta = (i / dirs) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const busSize = 2 + Math.floor(rand() * 3);
    // route shared by the bus: list of [angle, length]
    const base = Math.round(theta / (Math.PI / 4)) * (Math.PI / 4);
    const route: Array<[number, number]> = [];
    let ang = base;
    let total = 0;
    const target = 520 + rand() * 520;
    while (total < target) {
      const len = 70 + rand() * 170;
      route.push([ang, len]);
      total += len;
      const turn = rand() < 0.5 ? -1 : 1;
      ang = rand() < 0.55 ? base + turn * (Math.PI / 4) : base;
    }
    for (let b = 0; b < busSize; b++) {
      const off = (b - (busSize - 1) / 2) * 11;
      // start on a ring around the logo
      const r0 = 150 + rand() * 10;
      let x = Math.round((CX + Math.cos(theta) * r0 - Math.sin(theta) * off) * 10) / 10;
      let y = Math.round((CY + Math.sin(theta) * r0 + Math.cos(theta) * off) * 10) / 10;
      let d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const shorten = rand() * 0.35;
      route.forEach(([a, len], idx) => {
        const l = idx === route.length - 1 ? len * (1 - shorten) : len;
        x = Math.round((x + Math.cos(a) * l) * 10) / 10;
        y = Math.round((y + Math.sin(a) * l) * 10) / 10;
        d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      traces.push({ d, end: [x, y], pulse: rand() < 0.42, dur: 3.5 + rand() * 5, delay: -rand() * 8 });
    }
  }

  const parts: Part[] = [];
  let guard = 0;
  while (parts.length < 26 && guard++ < 500) {
    const x = rand() * VW;
    const y = rand() * VH;
    if (Math.hypot(x - CX, y - CY) < 260) continue;
    const chip = rand() < 0.35;
    const w = chip ? 40 + rand() * 34 : 14 + rand() * 8;
    const h = chip ? w * (0.6 + rand() * 0.5) : 8;
    if (parts.some(p => Math.abs(p.x - x) < (p.w + w) / 2 + 30 && Math.abs(p.y - y) < (p.h + h) / 2 + 30)) continue;
    parts.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), r: rand() < 0.5 ? 0 : 90, kind: chip ? 'chip' : 'smd' });
  }
  return { traces, parts };
}

const Board = memo(function Board({ bright = false }: { bright?: boolean }) {
  const { traces, parts } = useMemo(() => buildBoard(), []);
  const stroke = bright ? 'var(--trace-2)' : 'var(--trace)';
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      {/* concentric rings of the "well" */}
      {[118, 150, 196].map((r, i) => (
        <circle key={r} cx={CX} cy={CY} r={r} fill="none" stroke={stroke} strokeWidth={i === 1 ? 1.5 : 1} strokeDasharray={i === 2 ? '2 8' : undefined} />
      ))}
      <g fill="none" stroke={stroke} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round">
        {traces.map((t, i) => <path key={i} d={t.d} />)}
      </g>
      <g fill="var(--bg)" stroke={stroke} strokeWidth={2}>
        {traces.map((t, i) => <circle key={i} cx={t.end[0]} cy={t.end[1]} r={5} />)}
      </g>
      <g stroke={stroke} strokeWidth={1.6} fill="none">
        {parts.map((p, i) => (
          <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.r})`}>
            <rect x={-p.w / 2} y={-p.h / 2} width={p.w} height={p.h} rx={p.kind === 'chip' ? 3 : 1.5} />
            {p.kind === 'chip' && Array.from({ length: Math.max(3, Math.floor(p.w / 9)) }).map((_, k, arr) => {
              const px = -p.w / 2 + ((k + 0.5) * p.w) / arr.length;
              return (
                <g key={k}>
                  <line x1={px} y1={-p.h / 2} x2={px} y2={-p.h / 2 - 6} />
                  <line x1={px} y1={p.h / 2} x2={px} y2={p.h / 2 + 6} />
                </g>
              );
            })}
            {p.kind === 'chip' && <circle cx={-p.w / 2 + 6} cy={-p.h / 2 + 6} r={1.8} />}
          </g>
        ))}
      </g>
      {!bright && (
        <g fill="none" stroke="var(--pulse)" strokeWidth={2.6} strokeLinecap="round" className="ow-pulses">
          {traces.filter(t => t.pulse).map((t, i) => (
            <path
              key={i}
              d={t.d}
              pathLength={100}
              strokeDasharray="5 95"
              style={{ animation: `ow-trace ${t.dur}s linear ${t.delay}s infinite` }}
            />
          ))}
        </g>
      )}
    </svg>
  );
});

export function CircuitBackdrop({ centerY = 50 }: { centerY?: number }) {
  const spotRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let tx = 50, ty = 50, x = 50, y = 50;
    const onMove = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth) * 100;
      ty = (e.clientY / window.innerHeight) * 100;
    };
    const tick = () => {
      x += (tx - x) * 0.12;
      y += (ty - y) * 0.12;
      if (spotRef.current) {
        spotRef.current.style.setProperty('--mx', `${x}%`);
        spotRef.current.style.setProperty('--my', `${y}%`);
      }
      if (wrapRef.current) {
        wrapRef.current.style.transform = `translate3d(${(50 - x) * 0.12}px, ${(50 - y) * 0.12}px, 0) scale(1.03)`;
      }
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(raf); };
  }, []);

  return (
    <div className="absolute inset-0 overflow-hidden bg-canvas" aria-hidden>
      <div className="absolute inset-0 ow-grid-bg opacity-60" />
      <div ref={wrapRef} className="absolute inset-x-0 bottom-0 will-change-transform" style={{ top: `${(centerY - 50) * 2}vh` }}>
        <Board />
        <div
          ref={spotRef}
          className="absolute inset-0"
          style={{
            WebkitMaskImage: 'radial-gradient(circle 260px at var(--mx, 50%) var(--my, 50%), #000 0%, transparent 100%)',
            maskImage: 'radial-gradient(circle 260px at var(--mx, 50%) var(--my, 50%), #000 0%, transparent 100%)',
          }}
        >
          <Board bright />
        </div>
      </div>
      {/* vignette so the centre content reads clearly */}
      <div className="absolute inset-0" style={{ background: `radial-gradient(ellipse 65% 70% at 50% ${centerY + 12}%, transparent 0%, transparent 35%, var(--bg) 100%)`, opacity: 0.85 }} />
    </div>
  );
}
