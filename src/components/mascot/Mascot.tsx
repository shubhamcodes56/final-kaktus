'use client';

/**
 * "Volt" — the Openwell robot cat.
 * Inspired by the neon robot-cat model: a TV-screen head whose face is
 * drawn in light, cat ears, a headphone puck and banded legs.
 *
 * It trails the cursor (position is driven in a rAF loop straight on the
 * DOM, so it keeps up with fast mouse moves), switches between idle / walk /
 * run by speed, and changes expression with what the user is doing.
 * During a section change it stands under the moving edge and pushes it up.
 */

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';

export type MascotEmotion = 'neutral' | 'happy' | 'love' | 'surprised' | 'sleepy' | 'focused' | 'dizzy' | 'curious';
type Gait = 'idle' | 'walk' | 'run' | 'push' | 'ride';

export interface DeckTransitionDetail {
  dir: 1 | -1;
  duration: number;
  start: number;
}

export const DECK_EVENT = 'ow:deck-transition';

/** Shared easing so the cat moves exactly with the sliding panels. */
export const deckEase = (t: number) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);

const W = 104; // rendered width in px (viewBox 140 x 124)
const H = W * (124 / 140);

export function Mascot({ enabled = true }: { enabled?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [emotion, setEmotion] = useState<MascotEmotion>('happy');
  const [gait, setGait] = useState<Gait>('idle');
  const [dir, setDir] = useState<1 | -1>(1);
  const [visible, setVisible] = useState(false);
  const [jump, setJump] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;

    const state = {
      mx: window.innerWidth * 0.62, my: window.innerHeight * 0.7,
      x: window.innerWidth * 0.62, y: window.innerHeight * 0.85,
      dir: 1 as 1 | -1, lastMove: performance.now(), lastClick: 0,
      surprisedUntil: 0, dizzyUntil: 0, flips: [] as number[],
      hoverEmotion: null as MascotEmotion | null,
      deck: null as DeckTransitionDetail | null,
      gait: 'idle' as Gait, emotion: 'happy' as MascotEmotion, speed: 0,
      seen: false,
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      state.mx = e.clientX; state.my = e.clientY;
      state.lastMove = performance.now();
      if (!state.seen) {
        state.seen = true;
        state.x = e.clientX - 60; state.y = e.clientY + 30 + H;
        setVisible(true);
      }
      const el = e.target as Element | null;
      const tagged = el?.closest?.('[data-mascot]') as HTMLElement | null;
      if (tagged) state.hoverEmotion = (tagged.dataset.mascot as MascotEmotion) || 'happy';
      else if (el?.closest?.('a,button,[role="button"],input,textarea,select')) state.hoverEmotion = 'curious';
      else state.hoverEmotion = null;
    };
    const onDown = () => { state.lastClick = performance.now(); setJump(j => j + 1); };
    const onLeave = () => { state.hoverEmotion = null; };
    const onDeck = (e: Event) => { state.deck = (e as CustomEvent<DeckTransitionDetail>).detail; };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener(DECK_EVENT, onDeck);

    let raf = 0;
    let last = performance.now();
    let lastEmotionCheck = 0;

    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const vw = window.innerWidth, vh = window.innerHeight;

      let tx: number, ty: number, k: number;
      let deckGait: Gait | null = null;
      const deck = state.deck;
      if (deck) {
        const p = Math.min(1, (now - deck.start) / deck.duration);
        const e = deckEase(p);
        // The seam between the leaving and arriving panel.
        const seam = deck.dir === 1 ? vh * (1 - e) : vh * e;
        tx = Math.min(Math.max(state.mx, W), vw - W);
        // dir 1: head pressed against the seam from below; dir -1: riding on top of it
        ty = deck.dir === 1 ? seam + H - 4 : seam;
        ty = Math.min(Math.max(ty, H + 8), vh - 4);
        k = 0.5;
        deckGait = deck.dir === 1 ? 'push' : 'ride';
        if (p >= 1) state.deck = null;
      } else {
        // Trail just behind and below the pointer so it never covers it.
        tx = state.mx - state.dir * 44;
        ty = state.my + 22 + H;
        ty = Math.min(ty, vh - 2);
        k = 0.22;
      }

      const a = 1 - Math.pow(1 - k, dt / 16.67);
      const px = state.x, py = state.y;
      state.x += (tx - state.x) * a;
      state.y += (ty - state.y) * a;
      const vx = (state.x - px) * (16.67 / Math.max(dt, 1));
      const vy = (state.y - py) * (16.67 / Math.max(dt, 1));
      const speed = Math.hypot(vx, vy);
      state.speed = state.speed * 0.7 + speed * 0.3;

      // Facing: only turn when the cursor is clearly on the other side.
      const want: 1 | -1 = state.mx > state.x + 14 ? 1 : state.mx < state.x - 14 ? -1 : state.dir;
      if (want !== state.dir && !deck) {
        state.dir = want;
        state.flips.push(now);
        setDir(want);
      }

      const g: Gait = deckGait ?? (state.speed < 0.45 ? 'idle' : state.speed < 7.5 ? 'walk' : 'run');
      if (g !== state.gait) { state.gait = g; setGait(g); }

      const root = rootRef.current;
      if (root) {
        const lean = deckGait ? 0 : Math.max(-10, Math.min(10, vx * 0.9));
        root.style.transform = `translate3d(${state.x - W / 2}px, ${state.y - H}px, 0) rotate(${lean * 0.35}deg)`;
        const cycle = g === 'run' ? Math.max(0.2, 0.32 - state.speed * 0.004) : g === 'push' ? 0.22 : 0.52;
        root.style.setProperty('--m-cycle', `${cycle.toFixed(2)}s`);
      }

      if (now - lastEmotionCheck > 90) {
        lastEmotionCheck = now;
        state.flips = state.flips.filter(t => now - t < 1200);
        if (state.flips.length >= 5) { state.dizzyUntil = now + 1600; state.flips = []; }
        if (state.speed > 26) state.surprisedUntil = now + 650;

        let next: MascotEmotion;
        if (deck) next = deck.dir === 1 ? 'focused' : 'surprised';
        else if (now < state.dizzyUntil) next = 'dizzy';
        else if (now - state.lastClick < 650) next = 'love';
        else if (now < state.surprisedUntil) next = 'surprised';
        else if (state.hoverEmotion) next = state.hoverEmotion;
        else if (now - state.lastMove > 7000) next = 'sleepy';
        else if (g === 'run') next = 'happy';
        else next = 'neutral';
        if (next !== state.emotion) { state.emotion = next; setEmotion(next); }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener(DECK_EVENT, onDeck);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      ref={rootRef}
      aria-hidden
      className={clsx('ow-mascot pointer-events-none fixed left-0 top-0 z-[70] will-change-transform', `m-${gait}`, `e-${emotion}`)}
      style={{ width: W, height: H, opacity: visible ? 1 : 0, transition: 'opacity .4s' }}
    >
      {emotion === 'sleepy' && (
        <div className="m-zz absolute -top-3 font-tech text-[13px] font-bold" style={{ left: dir === 1 ? '68%' : '18%', color: 'var(--mascot-face)' }}>
          <span>z</span><span>z</span><span>Z</span>
        </div>
      )}
      {gait === 'push' && <div className="m-sweat absolute" style={{ left: dir === 1 ? '30%' : '62%', top: '8%' }} />}
      <div key={jump} className={clsx('h-full w-full', jump > 0 && 'm-hop')}>
        <svg viewBox="0 0 140 124" width={W} height={H} style={{ transform: dir === -1 ? 'scaleX(-1)' : undefined, overflow: 'visible' }}>
          {/* ground shadow */}
          <ellipse className="m-shadow" cx="76" cy="119" rx="40" ry="4" fill="#000" opacity="0.22" />

          <g className="m-bodywrap">
            {/* tail */}
            <g className="m-tail">
              <path d="M44 88 C 28 88, 18 76, 20 60 C 21 52, 28 48, 33 53" fill="none" stroke="var(--mascot-body)" strokeWidth="8" strokeLinecap="round" />
              <path d="M23 68 l 8 1" stroke="var(--mascot-joint)" strokeWidth="5" strokeLinecap="butt" />
            </g>

            {/* far legs (shaded) */}
            <Leg cls="leg leg-fb" x={50} far />
            <Leg cls="leg leg-ff" x={94} far />

            {/* body */}
            <ellipse cx="74" cy="88" rx="34" ry="17" fill="var(--mascot-body)" />
            <path d="M44 92 Q74 110 104 92" fill="none" stroke="var(--mascot-shade)" strokeWidth="4" opacity="0.55" strokeLinecap="round" />

            {/* near legs */}
            <Leg cls="leg leg-nb" x={58} />
            <Leg cls="leg leg-nf" x={102} />

            {/* collar */}
            <circle cx="92" cy="74" r="6.5" fill="var(--mascot-joint)" />
            <circle cx="92" cy="74" r="3" fill="none" stroke="var(--mascot-face)" strokeWidth="1.4" />

            {/* head */}
            <g className="m-head">
              <g className="m-ear m-ear-l">
                <path d="M60 26 L64 5 L78 19 Z" fill="var(--mascot-body)" stroke="var(--mascot-body)" strokeWidth="5" strokeLinejoin="round" />
                <path d="M64.5 20 L66 11 L72.5 18 Z" fill="var(--mascot-face)" opacity="0.9" />
              </g>
              <g className="m-ear m-ear-r">
                <path d="M90 19 L104 5 L108 26 Z" fill="var(--mascot-body)" stroke="var(--mascot-body)" strokeWidth="5" strokeLinejoin="round" />
                <path d="M95.5 18 L102 11 L103.5 20 Z" fill="var(--mascot-face)" opacity="0.9" />
              </g>

              <rect x="48" y="16" width="70" height="56" rx="22" fill="var(--mascot-body)" />
              <path d="M52 56 Q83 78 114 56" fill="none" stroke="var(--mascot-shade)" strokeWidth="4" opacity="0.5" />
              <rect x="55" y="23" width="56" height="41" rx="15" fill="var(--mascot-screen)" />
              <path d="M62 29 q6 -3 14 -2" stroke="#fff" strokeOpacity="0.22" strokeWidth="2.4" strokeLinecap="round" fill="none" />

              {/* headphone puck */}
              <circle cx="118" cy="44" r="8.5" fill="var(--mascot-body)" stroke="var(--mascot-shade)" strokeWidth="1.5" />
              <circle cx="118" cy="44" r="5" fill="var(--mascot-joint)" />
              <circle className="m-puck" cx="118" cy="44" r="6.8" fill="none" stroke="var(--mascot-face)" strokeWidth="1.3" />

              <g transform="translate(83 44)" className="m-face">
                <Face emotion={emotion} />
              </g>
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}

function Leg({ x, far = false, cls }: { x: number; far?: boolean; cls: string }) {
  const fill = far ? 'var(--mascot-shade)' : 'var(--mascot-body)';
  return (
    <g className={cls} style={{ transformOrigin: `${x}px 90px` }}>
      <rect x={x - 5.5} y={88} width={11} height={23} rx={5.5} fill={fill} />
      <rect x={x - 5.5} y={97} width={11} height={4.5} fill="var(--mascot-joint)" />
      <ellipse cx={x + 1.5} cy={111.5} rx={7.5} ry={4.6} fill={fill} />
      {!far && (
        <g fill="var(--mascot-joint)" opacity="0.55">
          <circle cx={x - 1} cy={113} r={0.9} />
          <circle cx={x + 2} cy={113.6} r={0.9} />
          <circle cx={x + 5} cy={113} r={0.9} />
        </g>
      )}
    </g>
  );
}

function Face({ emotion }: { emotion: MascotEmotion }) {
  const s = { stroke: 'var(--mascot-face)', strokeWidth: 2.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const f = { fill: 'var(--mascot-face)' };
  const catMouth = <path d="M-5.5 7 q2.75 3.4 5.5 0 q2.75 3.4 5.5 0" {...s} strokeWidth={2.2} />;
  const heart = (cx: number) => (
    <path transform={`translate(${cx} -3) scale(0.62)`} d="M0 6 C -9 -1, -7 -10, 0 -5 C 7 -10, 9 -1, 0 6 Z" {...f} />
  );

  switch (emotion) {
    case 'happy':
      return <g>{[-11, 11].map(cx => <path key={cx} d={`M${cx - 5.5} -1 q5.5 -8 11 0`} {...s} />)}{catMouth}</g>;
    case 'love':
      return <g className="m-pulse">{heart(-11)}{heart(11)}{catMouth}</g>;
    case 'surprised':
      return (
        <g>
          <circle cx={-11} cy={-3} r={5.6} {...s} strokeWidth={2.4} />
          <circle cx={11} cy={-3} r={5.6} {...s} strokeWidth={2.4} />
          <circle cx={-11} cy={-3} r={1.8} {...f} />
          <circle cx={11} cy={-3} r={1.8} {...f} />
          <circle cx={0} cy={9.5} r={2.6} {...s} strokeWidth={2} />
        </g>
      );
    case 'sleepy':
      return (
        <g>
          <path d="M-16 -1 q5 3 10 0" {...s} />
          <path d="M6 -1 q5 3 10 0" {...s} />
          <path d="M-3 9 h6" {...s} strokeWidth={2} />
        </g>
      );
    case 'focused':
      return (
        <g className="m-shake">
          <path d="M-16 -8 l8 4.5 l-8 4.5" {...s} />
          <path d="M16 -8 l-8 4.5 l8 4.5" {...s} />
          <path d="M-6 9 l3 -2 l3 2 l3 -2 l3 2" {...s} strokeWidth={2} />
        </g>
      );
    case 'dizzy':
      return (
        <g>
          {[-11, 11].map(cx => (
            <g key={cx} className="m-spin" style={{ transformOrigin: `${cx}px -3px` }}>
              <path d={`M${cx} -3 m-5 0 a5 5 0 1 1 5 5 a3 3 0 1 1 -3 -3`} {...s} strokeWidth={2} />
            </g>
          ))}
          <path d="M-7 10 q2 -3 4 0 t4 0 t4 0" {...s} strokeWidth={2} />
        </g>
      );
    case 'curious':
      return (
        <g>
          <ellipse className="m-eye" cx={-11} cy={-3} rx={4.6} ry={6} {...f} />
          <ellipse className="m-eye" cx={11} cy={-2} rx={3} ry={3.8} {...f} />
          <circle cx={1} cy={9} r={2.2} {...s} strokeWidth={2} />
        </g>
      );
    default:
      return (
        <g>
          <ellipse className="m-eye" cx={-11} cy={-3} rx={3.7} ry={5.2} {...f} />
          <ellipse className="m-eye" cx={11} cy={-3} rx={3.7} ry={5.2} {...f} />
          {catMouth}
        </g>
      );
  }
}
