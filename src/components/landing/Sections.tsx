'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  ArrowRight, Settings, Cpu, Cable, Zap, CircuitBoard, Usb, TerminalSquare, Box, Component,
  MonitorDot, Database, Rocket, Check, Sparkles, MessageSquareText, Waypoints, Activity, Send,
} from 'lucide-react';
import { OpenwellLockup, OpenwellMark, OpenwellText } from '@/components/brand/Logo';

const HERO_WELL_VH = 27;
import { CircuitBackdrop } from './CircuitBackdrop';
import { Reveal, useDeck, usePanelActive } from './Deck';

/* ─────────────── shared bits ─────────────── */

export function EnterButton({ onEnter, size = 'lg', className }: { onEnter: () => void; size?: 'sm' | 'lg'; className?: string }) {
  return (
    <button
      type="button"
      onClick={onEnter}
      data-mascot="love"
      className={clsx(
        'ow-btn-sheen group inline-flex items-center gap-3 rounded-full bg-accent font-tech font-semibold uppercase tracking-[0.16em] text-accent-ink transition-all duration-300 hover:scale-[1.03] active:scale-95 cursor-pointer',
        size === 'lg' ? 'h-14 pl-7 pr-2 text-[13px]' : 'h-9 pl-4 pr-1.5 text-[10.5px]',
        className,
      )}
      style={{ boxShadow: '0 10px 40px -10px var(--glow)' }}
    >
      Enter Workspace
      <span className={clsx('grid place-items-center rounded-full bg-accent-ink text-accent transition-transform duration-300 group-hover:translate-x-0.5', size === 'lg' ? 'h-10 w-10' : 'h-6 w-6')}>
        <ArrowRight size={size === 'lg' ? 18 : 13} />
      </span>
    </button>
  );
}

function SectionShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx('relative mx-auto flex min-h-full w-full max-w-7xl flex-col justify-center px-6 md:px-16', !className?.includes('pt-') && 'pb-20 pt-28', className)}>
      {children}
    </section>
  );
}

function Kicker({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <Reveal className="mb-6 flex items-center gap-3">
      <span className="font-tech text-[11px] text-accent">{n}</span>
      <span className="h-px w-8 bg-accent" />
      <span className="ow-label text-muted">{children}</span>
    </Reveal>
  );
}

/* ─────────────── 0. Hero ─────────────── */

export function HeroSection({ onEnter }: { onEnter: () => void }) {
  const { next } = useDeck();
  const active = usePanelActive();
  return (
    <div className="relative h-full w-full overflow-hidden">
      <CircuitBackdrop centerY={HERO_WELL_VH} />

      {/* the mark sits right in the centre of the circuit "well" */}
      <div className="absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2" style={{ top: `${HERO_WELL_VH}vh` }}>
        <motion.div
          initial={{ opacity: 0, scale: 0.6, rotate: -120 }}
          animate={active ? { opacity: 1, scale: 1, rotate: 0 } : {}}
          transition={{ duration: 1.2, ease: [0.2, 0.8, 0.2, 1] }}
          className="relative grid place-items-center"
        >
          <span className="absolute h-[150px] w-[150px] rounded-full border border-dashed border-line-2" style={{ animation: 'ow-spin 40s linear infinite' }} />
          <span className="absolute h-40 w-40 rounded-full" style={{ background: 'radial-gradient(circle, var(--accent-soft), transparent 70%)' }} />
          <OpenwellMark className="w-[92px] text-ink" glow spin />
        </motion.div>
      </div>

      <div className="relative z-10 flex h-full flex-col items-center px-6 text-center" style={{ paddingTop: `calc(${HERO_WELL_VH}vh + 108px)` }}>
        <motion.div
          initial={{ clipPath: 'inset(0 50% 0 50%)', opacity: 0 }}
          animate={active ? { clipPath: 'inset(0 0% 0 0%)', opacity: 1 } : {}}
          transition={{ duration: 1.1, delay: 0.35, ease: [0.7, 0, 0.2, 1] }}
          className="mb-7 text-ink"
        >
          <h1 className="sr-only">OPENWELL LABS</h1>
          <OpenwellText className="w-[min(64vw,330px)]" />
        </motion.div>

        <Reveal delay={0.5} className="max-w-3xl">
          <p className="font-display text-[clamp(1.5rem,3.4vw,2.6rem)] font-extralight leading-[1.15] tracking-[-0.01em] text-ink">
            Hardware, from a sentence <span className="text-accent">to a working board.</span>
          </p>
        </Reveal>
        <Reveal delay={0.65} className="mt-5 max-w-xl">
          <p className="text-[15px] leading-relaxed text-muted md:text-base">
            Describe what you want to build. The Openwell co-pilot picks the parts, wires the circuit, writes the firmware and flashes your microcontroller.
          </p>
        </Reveal>

        <Reveal delay={0.8} className="mt-10 flex flex-col items-center gap-4 sm:flex-row">
          <EnterButton onEnter={onEnter} />
          <button
            type="button"
            onClick={next}
            className="inline-flex h-14 items-center gap-2 rounded-full border border-line-2 px-6 font-tech text-[12px] uppercase tracking-[0.16em] text-ink backdrop-blur-sm transition-colors hover:border-accent hover:text-accent cursor-pointer"
          >
            What is Openwell?
          </button>
        </Reveal>
      </div>

      {/* scroll hint */}
      <button
        type="button"
        onClick={next}
        className="absolute bottom-8 left-1/2 z-10 hidden -translate-x-1/2 [@media(min-height:780px)]:flex flex-col items-center gap-3 text-muted transition-colors hover:text-ink cursor-pointer"
      >
        <span className="relative flex h-9 w-[22px] justify-center rounded-full border border-current pt-1.5">
          <span className="h-1.5 w-1 rounded-full bg-current" style={{ animation: 'ow-scroll-hint 1.6s ease-in-out infinite' }} />
        </span>
        <span className="ow-label">Scroll to know more</span>
      </button>
    </div>
  );
}

/* ─────────────── demo mocks ─────────────── */

const PROMPT = 'Build a plant monitor: ESP32, soil sensor and a small OLED.';
const REPLY = [
  { k: 'MCU', v: 'ESP32-DevKitC · 3.3 V logic' },
  { k: 'Sensor', v: 'Capacitive soil probe → GPIO34 (ADC1)' },
  { k: 'Display', v: 'SSD1306 OLED → I²C SDA 21 / SCL 22' },
  { k: 'Check', v: 'All pins within 12 mA · no 5 V on GPIO' },
  { k: 'Firmware', v: 'plant_monitor.ino compiled · 182 KB' },
];

function CopilotMock() {
  const active = usePanelActive();
  const [typed, setTyped] = useState(0);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!active) { setTyped(0); setShown(0); return; }
    let i = 0;
    let lines = 0;
    let t2: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      const t = setInterval(() => {
        i += 1;
        setTyped(i);
        if (i >= PROMPT.length) {
          clearInterval(t);
          t2 = setInterval(() => { lines += 1; setShown(lines); if (lines >= REPLY.length) clearInterval(t2); }, 420);
        }
      }, 28);
    }, 700);
    return () => { clearTimeout(start); if (t2) clearInterval(t2); };
  }, [active]);

  return (
    <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-line-2 bg-surface/90 shadow-2xl backdrop-blur-xl">
      <div className="flex h-10 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2">
          <OpenwellMark className="w-4 text-accent" />
          <span className="font-tech text-[12px] tracking-wider text-ink">Co-pilot</span>
        </div>
        <span className="flex items-center gap-1.5 font-mono text-[10px] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" style={{ animation: 'm-puck 1.6s infinite' }} /> reasoning
        </span>
      </div>
      <div className="space-y-4 p-5">
        <div className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-[13.5px] text-accent-ink">
          {PROMPT.slice(0, typed)}
          {typed < PROMPT.length && <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 bg-current" style={{ animation: 'ow-caret 1s steps(1) infinite' }} />}
        </div>
        <div className="space-y-2">
          {REPLY.map((r, i) => (
            <motion.div
              key={r.k}
              initial={false}
              animate={i < shown ? { opacity: 1, x: 0 } : { opacity: 0, x: -12 }}
              transition={{ duration: 0.35 }}
              className="flex items-start gap-3 rounded-xl border border-line bg-canvas/60 px-3.5 py-2.5"
            >
              <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Check size={11} strokeWidth={3} /></span>
              <span className="w-16 shrink-0 font-tech text-[11px] uppercase tracking-wider text-faint">{r.k}</span>
              <span className="font-mono text-[12px] text-ink">{r.v}</span>
            </motion.div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line px-4 py-3">
        <span className="flex-1 text-[12.5px] text-faint">Message the co-pilot…</span>
        <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-accent-ink"><Send size={13} /></span>
      </div>
    </div>
  );
}

const SERIAL = ['> boot ok · esp32 @ 240 MHz', '> soil: 612 (dry)', '> pump: ON', '> soil: 488 (ok)', '> pump: OFF', '> led heartbeat ♥'];

function SimulateMock() {
  const active = usePanelActive();
  const [lines, setLines] = useState(0);
  useEffect(() => {
    if (!active) { setLines(0); return; }
    let n = 0;
    const t = setInterval(() => { n = (n + 1) % (SERIAL.length + 3); setLines(n); }, 700);
    return () => clearInterval(t);
  }, [active]);

  return (
    <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-line-2 bg-surface/90 shadow-2xl backdrop-blur-xl">
      <div className="flex h-10 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2">
          <span className="flex gap-1.5">{[0, 1, 2].map(i => <span key={i} className="h-2.5 w-2.5 rounded-full bg-line-2" />)}</span>
          <span className="ml-2 rounded-md border border-line bg-canvas/60 px-2 py-0.5 font-mono text-[10.5px] text-ink">plant-monitor.ow</span>
        </div>
        <span className="flex items-center gap-1.5 font-mono text-[10px] text-accent">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" style={{ animation: 'm-puck 1.2s infinite' }} /> simulating
        </span>
      </div>
      <div className="relative aspect-[16/9] ow-dots-bg">
        <svg viewBox="0 0 480 270" className="absolute inset-0 h-full w-full">
          {/* wires */}
          <g fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path id="w1" d="M168 110 H250 V80 H312" stroke="var(--trace-2)" />
            <path d="M168 110 H250 V80 H312" stroke="var(--accent)" strokeDasharray="6 14" style={{ animation: 'ow-flow 0.9s linear infinite' }} />
            <path d="M168 150 H230 V200 H330" stroke="var(--trace-2)" />
            <path d="M168 150 H230 V200 H330" stroke="var(--pulse)" strokeDasharray="4 16" style={{ animation: 'ow-flow 1.3s linear infinite' }} />
            <path d="M360 80 H400 V130" stroke="var(--trace-2)" />
            <path d="M168 190 H200 V240 H400 V170" stroke="var(--trace-2)" />
          </g>
          {/* MCU */}
          <g>
            <rect x="70" y="80" width="98" height="130" rx="8" fill="var(--surface-2)" stroke="var(--line-2)" />
            {Array.from({ length: 7 }).map((_, i) => (
              <g key={i}>
                <rect x="62" y={92 + i * 16} width="8" height="4" fill="var(--trace-2)" />
                <rect x="168" y={92 + i * 16} width="8" height="4" fill="var(--trace-2)" />
              </g>
            ))}
            <text x="119" y="140" textAnchor="middle" fontFamily="var(--font-ow-tech)" fontSize="13" fill="var(--ink)">ESP32</text>
            <text x="119" y="157" textAnchor="middle" fontFamily="var(--font-custom-mono)" fontSize="8" fill="var(--ink-2)">DEVKIT-C</text>
          </g>
          {/* resistor */}
          <g transform="translate(312 72)">
            <rect width="48" height="16" rx="8" fill="var(--surface-2)" stroke="var(--line-2)" />
            {[12, 20, 28].map(x => <rect key={x} x={x} y="1" width="4" height="14" fill="var(--accent)" opacity=".75" />)}
          </g>
          {/* led */}
          <g transform="translate(400 150)">
            <circle r="22" fill="var(--accent)" opacity=".25" style={{ animation: 'ow-led 1.4s infinite' }} />
            <circle r="11" fill="var(--accent)" style={{ animation: 'ow-led 1.4s infinite' }} />
            <circle r="11" fill="none" stroke="var(--line-2)" />
          </g>
          {/* sensor */}
          <g transform="translate(330 186)">
            <rect width="30" height="28" rx="4" fill="var(--surface-2)" stroke="var(--line-2)" />
            <path d="M8 28 v22 M22 28 v22" stroke="var(--trace-2)" strokeWidth="3" strokeLinecap="round" />
          </g>
        </svg>
        <div className="absolute bottom-3 left-3 right-3 rounded-lg border border-line bg-canvas/85 p-3 font-mono text-[11px] leading-[1.6] backdrop-blur">
          <div className="mb-1 ow-label text-faint">Serial · 115200</div>
          {SERIAL.slice(Math.max(0, lines - 3), lines).map((l, i) => (
            <div key={l + i} className={i === Math.min(lines, 3) - 1 ? 'text-accent' : 'text-muted'}>{l}</div>
          ))}
          {lines === 0 && <div className="text-faint">waiting for boot…</div>}
        </div>
      </div>
    </div>
  );
}

/* ─────────────── 1. Platform · Co-pilot · Simulation ─────────────── */

const ARC_ICONS = [Settings, CircuitBoard, Cpu, Cable, TerminalSquare, Box, Component, Zap, Database, Usb, MonitorDot, Rocket];

const FEATURES: [typeof Zap, string, string][] = [
  [MessageSquareText, 'Words → schematic', 'Natural-language synthesis'],
  [Zap, 'Pin-safe', 'Voltage & current rules'],
  [TerminalSquare, 'Live C++', 'Compiled while you watch'],
  [Activity, 'Telemetry', 'Live two-way serial'],
  [MonitorDot, 'Simulation', 'Virtual hardware, no parts burned'],
  [Usb, 'One-click flash', 'Straight over USB'],
];

const DEMOS = [
  {
    id: 'copilot',
    tab: 'Co-pilot',
    title: <>Say it. <span className="text-accent">It gets wired.</span></>,
    body: 'Describe the device or subsystem. Openwell resolves pin assignments, checks electrical limits and writes production C++ for your board.',
  },
  {
    id: 'simulate',
    tab: 'Simulation',
    title: <>Test it before <span className="text-accent">you solder it.</span></>,
    body: 'Run your firmware against virtual hardware. Watch current flow through the wires, LEDs light up and the serial monitor talk back — no parts burned.',
  },
] as const;

function DemoTabs() {
  const active = usePanelActive();
  const [tab, setTab] = useState(0);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    if (!active || pinned) return;
    const t = setInterval(() => setTab(v => (v + 1) % DEMOS.length), 9000);
    return () => clearInterval(t);
  }, [active, pinned]);
  const d = DEMOS[tab];
  return (
    <div className="w-full max-w-xl">
      <div className="mb-4 flex items-center gap-1 rounded-full border border-line bg-surface/60 p-1 backdrop-blur w-fit">
        {DEMOS.map((x, i) => (
          <button
            key={x.id}
            type="button"
            onClick={() => { setTab(i); setPinned(true); }}
            className={clsx('relative rounded-full px-4 py-1.5 font-tech text-[12px] tracking-wide transition-colors cursor-pointer',
              tab === i ? 'text-accent-ink' : 'text-muted hover:text-ink')}
          >
            {tab === i && <motion.span layoutId="demo-pill" className="absolute inset-0 rounded-full bg-accent" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
            <span className="relative">{String(i + 1).padStart(2, '0')} · {x.tab}</span>
          </button>
        ))}
      </div>
      <motion.div key={d.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}>
        <h3 className="font-display text-[clamp(1.25rem,2vw,1.7rem)] font-extralight leading-tight tracking-[-0.01em]">{d.title}</h3>
        <p className="mt-2 max-w-lg text-[13.5px] leading-relaxed text-muted">{d.body}</p>
        <div className="mt-4 h-[clamp(280px,46vh,400px)]">
          {d.id === 'copilot' ? <CopilotMock /> : <SimulateMock />}
        </div>
        {d.id === 'simulate' && (
          <Link href="/how-to-use" className="group mt-3 inline-flex items-center gap-2 font-tech text-[11px] uppercase tracking-[0.16em] text-ink hover:text-accent">
            Step-by-step guide <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
          </Link>
        )}
      </motion.div>
    </div>
  );
}

export function PlatformSection() {
  const active = usePanelActive();
  return (
    <SectionShell className="pb-12 pt-24">
      <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-14">
        <div>
          <Kicker n="01">The platform</Kicker>
          <div className="mb-6 flex h-12 items-end gap-1.5">
            {ARC_ICONS.map((Icon, i) => {
              const c = (ARC_ICONS.length - 1) / 2;
              const dd = Math.abs(i - c);
              return (
                <motion.div
                  key={i}
                  initial={false}
                  animate={active ? { opacity: 1, y: dd * dd * 0.7 } : { opacity: 0, y: dd * dd * 0.7 + 30 }}
                  transition={{ duration: 0.6, delay: active ? 0.4 + i * 0.04 : 0 }}
                  className="grid h-8 w-8 place-items-center rounded-full border border-line bg-surface/80 text-muted backdrop-blur"
                  whileHover={{ y: dd * dd * 0.7 - 6, color: 'var(--accent)' }}
                >
                  <Icon size={14} strokeWidth={1.5} />
                </motion.div>
              );
            })}
          </div>
          <Reveal delay={0.1}>
            <h2 className="font-display text-[clamp(1.5rem,2.6vw,2.35rem)] font-extralight leading-[1.15] tracking-[-0.015em]">
              An open well of hardware know-how. Design, wire and build <span className="text-accent">in the AI-first era.</span>
            </h2>
          </Reveal>
          <Reveal delay={0.2} className="mt-4 max-w-xl">
            <p className="text-[15px] leading-relaxed text-muted">
              Openwell Labs is an intelligent hardware engineering studio. Talk to it like a colleague — it reasons about voltages, pins and parts, and keeps every step reviewable.
            </p>
          </Reveal>
          <div className="mt-7 grid max-w-xl grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
            {FEATURES.map(([Icon, a, b], i) => (
              <Reveal key={a} delay={0.3 + i * 0.06} className="bg-canvas/80 px-4 py-3.5 backdrop-blur">
                <Icon size={15} className="text-accent" />
                <div className="mt-2 font-tech text-[14px] leading-tight text-ink">{a}</div>
                <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{b}</div>
              </Reveal>
            ))}
          </div>
        </div>
        <Reveal delay={0.25} y={50} className="flex justify-center lg:justify-end">
          <DemoTabs />
        </Reveal>
      </div>
    </SectionShell>
  );
}

/* ─────────────── 2. Workflow + Pricing ─────────────── */

const STEPS = [
  { icon: MessageSquareText, t: 'Describe', d: 'Tell the co-pilot what the device should do, in plain words.' },
  { icon: Waypoints, t: 'Wire', d: 'Parts are chosen and wired step by step on the canvas.' },
  { icon: Activity, t: 'Simulate', d: 'Firmware runs on virtual hardware with live serial.' },
  { icon: Usb, t: 'Flash', d: 'Plug in your board and flash it over USB in one click.' },
];

const PLANS = [
  { id: 'free', name: 'Free', price: '₹0', per: '/mo', blurb: 'Learning and simple circuits.', feats: ['75k tokens daily', 'Standard speed', 'Gemini 2.5 Flash & Flash Lite'] },
  { id: 'starter', name: 'Starter', price: '₹39', per: '/week', blurb: 'Better reasoning for a week.', feats: ['165k tokens daily', 'Fast processing', 'Unlocks Gemini 3.5 Flash', '7 days full access'], popular: true },
  { id: 'booster', name: 'Booster', price: '₹69', per: '/2 weeks', blurb: 'For mid-sized projects.', feats: ['255k tokens daily', 'Priority processing', 'Unlocks 3.5 & 3.6 Flash', '14 days full access'] },
  { id: 'pro', name: 'Pro', price: '₹169', per: '/month', blurb: 'Serious builders and engineers.', feats: ['335k tokens daily', 'Max processing speed', 'Unlocks 3.7 & 3.8 Flash', '30 days full access'] },
];

export function WorkflowPricingSection({ onEnter }: { onEnter: () => void }) {
  const active = usePanelActive();
  const { goTo, count } = useDeck();
  return (
    <SectionShell className="pb-10 pt-24">
      {/* workflow */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <Kicker n="02">How it works</Kicker>
          <Reveal>
            <h2 className="font-display text-[clamp(1.45rem,2.5vw,2.2rem)] font-extralight leading-[1.1] tracking-[-0.015em]">
              Four moves from idea <span className="text-accent">to a blinking LED.</span>
            </h2>
          </Reveal>
        </div>
      </div>
      <div className="relative mt-6">
        <svg className="absolute left-0 right-0 top-5 hidden h-2 w-full md:block" preserveAspectRatio="none" viewBox="0 0 100 4">
          <line x1="2" y1="2" x2="98" y2="2" stroke="var(--line-2)" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
          <motion.line
            x1="2" y1="2" x2="98" y2="2" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke"
            initial={false}
            animate={active ? { pathLength: 1 } : { pathLength: 0 }}
            transition={{ duration: 1.6, delay: active ? 0.5 : 0, ease: 'easeInOut' }}
          />
        </svg>
        <div className="grid grid-cols-2 gap-5 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <Reveal key={s.t} delay={0.2 + i * 0.14} className="relative">
              <div className="relative z-10 mb-3 grid h-11 w-11 place-items-center rounded-xl border border-line-2 bg-surface text-accent shadow-lg">
                <s.icon size={18} strokeWidth={1.6} />
                <span className="absolute -right-2 -top-2 rounded-full bg-accent px-1.5 py-0.5 font-tech text-[9px] font-bold text-accent-ink">{String(i + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="font-tech text-base text-ink">{s.t}</h3>
              <p className="mt-1 max-w-[15rem] text-[12.5px] leading-snug text-muted">{s.d}</p>
            </Reveal>
          ))}
        </div>
      </div>

      {/* pricing */}
      <div className="mt-9 flex flex-wrap items-baseline justify-between gap-3 border-t border-line pt-6">
        <Reveal className="flex items-baseline gap-3">
          <span className="font-tech text-[11px] text-accent">03</span>
          <h2 className="font-display text-[clamp(1.25rem,2vw,1.75rem)] font-extralight tracking-[-0.01em]">
            Simple, <span className="text-accent">transparent</span> pricing.
          </h2>
        </Reveal>
        <Reveal delay={0.1}>
          <button type="button" onClick={() => goTo(count - 1)} className="group inline-flex items-center gap-2 text-[13px] text-muted hover:text-ink cursor-pointer">
            Need custom limits? Team access, bigger token pools or custom models —
            <span className="inline-flex items-center gap-1 font-tech text-[11px] uppercase tracking-[0.16em] text-ink group-hover:text-accent">contact us <ArrowRight size={13} /></span>
          </button>
        </Reveal>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((p, i) => (
          <Reveal key={p.id} delay={0.2 + i * 0.07}>
            <div className={clsx('group relative flex h-full flex-col rounded-2xl border p-5 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1',
              p.popular ? 'border-accent bg-surface' : 'border-line bg-surface/70 hover:border-line-2')}
              style={p.popular ? { boxShadow: '0 20px 60px -25px var(--glow)' } : undefined}
            >
              {p.popular && <span className="absolute -top-2.5 left-5 rounded-full bg-accent px-2.5 py-0.5 font-tech text-[9px] font-bold uppercase tracking-[0.2em] text-accent-ink">Popular</span>}
              <div className="flex items-baseline justify-between gap-2">
                <div className="font-tech text-base text-ink">{p.name}</div>
                <div className="flex items-baseline gap-1">
                  <span className="font-tech text-2xl font-semibold text-ink">{p.price}</span>
                  <span className="text-[11px] text-faint">{p.per}</span>
                </div>
              </div>
              <div className="mt-0.5 text-[12px] text-muted">{p.blurb}</div>
              <ul className="mt-3 flex-1 space-y-1.5">
                {p.feats.map(f => (
                  <li key={f} className="flex items-start gap-2 text-[12px] text-muted">
                    <Check size={12} className="mt-0.5 shrink-0 text-accent" /> {f}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={p.id === 'free' ? onEnter : () => goTo(count - 1)}
                className={clsx('mt-4 h-9 rounded-lg font-tech text-[11px] font-semibold uppercase tracking-[0.14em] transition-all cursor-pointer',
                  p.popular ? 'bg-accent text-accent-ink hover:opacity-90' : 'border border-line-2 text-ink hover:border-accent hover:text-accent')}
              >
                {p.id === 'free' ? 'Start building' : 'Ask about ' + p.name}
              </button>
            </div>
          </Reveal>
        ))}
      </div>
    </SectionShell>
  );
}

/* ─────────────── 3. Contact + CTA + footer ─────────────── */


export function ContactSection({ onEnter }: { onEnter: () => void }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="flex min-h-full flex-col">
      <SectionShell className="flex-1">
        <div className="grid grid-cols-1 items-center gap-14 lg:grid-cols-2">
          <div>
            <Kicker n="04">Ready?</Kicker>
            <Reveal>
              <h2 className="font-display text-[clamp(2.1rem,4.6vw,4rem)] font-extralight leading-[1.02] tracking-[-0.025em]">
                Let&apos;s build<br /><span className="text-accent">something real.</span>
              </h2>
            </Reveal>
            <Reveal delay={0.12} className="mt-6 max-w-md">
              <p className="text-muted">Sign in with Google, open the workspace and describe your first circuit.</p>
            </Reveal>
            <Reveal delay={0.22} className="mt-9">
              <EnterButton onEnter={onEnter} />
            </Reveal>
          </div>

          <Reveal delay={0.2} y={40}>
            <form
              className="rounded-3xl border border-line bg-surface/80 p-6 backdrop-blur-xl md:p-8"
              onSubmit={e => { e.preventDefault(); setSent(true); (e.target as HTMLFormElement).reset(); }}
            >
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-accent" />
                <span className="font-tech text-lg text-ink">Issue, idea or question?</span>
              </div>
              <p className="mt-2 text-sm text-muted">We read everything and reply within <span className="text-ink">2–3 days</span>.</p>
              <input type="email" required placeholder="you@example.com"
                className="mt-6 h-12 w-full rounded-xl border border-line bg-canvas/70 px-4 text-sm text-ink placeholder:text-faint outline-none transition focus:border-accent" />
              <textarea required rows={4} placeholder="Tell us what happened…"
                className="mt-3 w-full resize-none rounded-xl border border-line bg-canvas/70 px-4 py-3 text-sm text-ink placeholder:text-faint outline-none transition focus:border-accent" />
              <button type="submit" className="mt-4 h-12 w-full rounded-xl bg-ink font-tech text-[12px] font-semibold uppercase tracking-[0.16em] text-canvas transition hover:opacity-90 cursor-pointer">
                {sent ? 'Sent — thank you!' : 'Send message'}
              </button>
            </form>
          </Reveal>
        </div>
      </SectionShell>

      <footer className="border-t border-line px-6 py-8 md:px-12">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <OpenwellLockup className="w-40 text-ink" />
          <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
            <Link href="/app-info" className="hover:text-ink">About</Link>
            <Link href="/how-to-use" className="hover:text-ink">How to use</Link>
            <Link href="/terms" className="hover:text-ink">Terms</Link>
            <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          </nav>
          <div className="flex items-center gap-3 text-[12px] text-faint">
            <span>© {new Date().getFullYear()} Openwell Labs</span>
            <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest">Prototype</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
