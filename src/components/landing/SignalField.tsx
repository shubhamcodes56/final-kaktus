'use client';

/**
 * Background for everything after the hero: an oscilloscope screen.
 * A faint graticule, a few live waveforms and drifting "electrons".
 * The waveform family changes with the section (sine → digital clock →
 * PWM → noise…), blending smoothly between them.
 */

import { useEffect, useRef } from 'react';

function readVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// one waveform per section index
const MODES = ['sine', 'square', 'pwm', 'saw', 'pulse', 'sine', 'square', 'sine'] as const;

function wave(mode: (typeof MODES)[number], x: number, t: number, phase: number) {
  const u = x * 0.012 + t * 1.4 + phase;
  switch (mode) {
    case 'square': return Math.sign(Math.sin(u)) * 0.9;
    case 'pwm': { const f = ((u / (Math.PI * 2)) % 1 + 1) % 1; return f < 0.3 + 0.25 * Math.sin(t * 0.7 + phase) ? 0.9 : -0.9; }
    case 'saw': { const f = ((u / (Math.PI * 2)) % 1 + 1) % 1; return f * 2 - 1; }
    case 'pulse': { const f = ((u / (Math.PI * 2)) % 1 + 1) % 1; return Math.exp(-Math.pow((f - 0.5) * 9, 2)) * 1.8 - 0.4; }
    default: return Math.sin(u) * 0.8 + Math.sin(u * 2.7 + phase) * 0.2;
  }
}

export function SignalField({ section }: { section: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sectionRef = useRef(section);
  useEffect(() => { sectionRef.current = section; }, [section]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    let colors = { trace: '', pulse: '', grid: '', accent: '' };
    const loadColors = () => {
      colors = { trace: readVar('--trace-2'), pulse: readVar('--pulse'), grid: readVar('--grid'), accent: readVar('--accent') };
    };
    loadColors();
    const mo = new MutationObserver(loadColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    let w = 0, h = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), v: 0.0004 + Math.random() * 0.0012, r: 0.6 + Math.random() * 1.6 }));
    let blend = 0; // 0..1 cross-fade between previous and current mode
    let from: (typeof MODES)[number] = MODES[0];
    let to: (typeof MODES)[number] = MODES[0];

    const draw = (now: number) => {
      const t = now / 1000;
      const want = MODES[sectionRef.current % MODES.length];
      if (want !== to) { from = to; to = want; blend = 0; }
      blend = Math.min(1, blend + 0.02);

      ctx.clearRect(0, 0, w, h);

      // graticule
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      const step = 64;
      ctx.beginPath();
      for (let x = (w % step) / 2; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = (h % step) / 2; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      // waveforms
      const lanes = [0.28, 0.5, 0.74];
      lanes.forEach((lane, li) => {
        const amp = h * (li === 1 ? 0.07 : 0.045);
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const a = wave(from, x, t * (0.8 + li * 0.25), li * 1.7);
          const b = wave(to, x, t * (0.8 + li * 0.25), li * 1.7);
          const y = h * lane + (a * (1 - blend) + b * blend) * amp;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = li === 1 ? colors.accent : colors.trace;
        ctx.globalAlpha = li === 1 ? 0.35 : 0.55;
        ctx.lineWidth = li === 1 ? 1.6 : 1.1;
        ctx.stroke();
      });

      // scanning "beam"
      const scan = ((t * 0.12) % 1) * w;
      const grad = ctx.createLinearGradient(scan - 140, 0, scan, 0);
      grad.addColorStop(0, 'transparent');
      grad.addColorStop(1, colors.accent);
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = grad;
      ctx.fillRect(scan - 140, 0, 140, h);

      // electrons drifting along the lanes
      ctx.fillStyle = colors.pulse;
      particles.forEach((p, i) => {
        p.x += p.v;
        if (p.x > 1.02) { p.x = -0.02; p.y = Math.random(); }
        const yy = p.y * h + Math.sin(t + i) * 6;
        ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(t * 0.8 + i));
        ctx.beginPath();
        ctx.arc(p.x * w, yy, p.r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); mo.disconnect(); window.removeEventListener('resize', resize); };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
