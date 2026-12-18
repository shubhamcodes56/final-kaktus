'use client';

/**
 * "Enter Workspace" transition + sign-in.
 *
 * The two reaching hands (sampled into stipple particles from the source
 * image so they stay crisp and take the theme colour) slide in from opposite
 * sides. Just before the fingertips meet they hold, and a retro program
 * window unfolds from a grid line between them: sign-in happens inside it.
 * Once the visitor is signed in the window folds away, the hands close the
 * last gap, a spark fires and a flash opens into the workspace.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { signOut, type User } from 'firebase/auth';
import { auth, signInWithGoogle } from '@/lib/firebase';
import { useAuth } from '@/components/AuthProvider';
import { OpenwellMark } from '@/components/brand/Logo';

const SRC = '/brand/hands.jpg';
// fingertip gap in the source image (600 x 215)
const SPLIT_X = 307;
const TOUCH_Y = 108;

interface Pt { x: number; y: number; side: -1 | 1; a: number; jx: number; jy: number; d: number }

let cache: { pts: Pt[]; w: number; h: number } | null = null;

async function samplePoints(): Promise<{ pts: Pt[]; w: number; h: number }> {
  if (cache) return cache;
  const img = new Image();
  img.src = SRC;
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  const pts: Pt[] = [];
  const step = 2;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const b = (data[i] + data[i + 1] + data[i + 2]) / 3;
      if (b < 70) continue;
      const side: -1 | 1 = x < SPLIT_X ? -1 : 1;
      pts.push({
        x, y, side,
        a: Math.min(1, (b - 50) / 170),
        jx: (Math.random() - 0.5) * 2,
        jy: (Math.random() - 0.5) * 2,
        // distance from the fingertip: the wrist end trails a little
        d: Math.min(1, Math.abs(x - SPLIT_X) / 300),
      });
    }
  }
  cache = { pts, w, h };
  return cache;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Same destination rules as the original login page. */
async function destinationFor(u: User, requested: string | null): Promise<string> {
  let role = 'USER';
  try {
    const token = await u.getIdTokenResult(true);
    if (token?.claims?.role) role = token.claims.role as string;
  } catch (e) {
    console.warn('Could not read custom claims:', e);
  }
  let to = requested;
  if (to) {
    try {
      const safe = new URL(to, window.location.origin);
      to = safe.origin === window.location.origin ? `${safe.pathname}${safe.search}${safe.hash}` : null;
    } catch {
      to = null;
    }
  }
  if (!to || to === '/') to = role === 'ADMIN' || role === 'SUPER_ADMIN' ? '/admin' : '/ide';
  const isAndroid = /Android/i.test(navigator.userAgent);
  if (isAndroid && to.split(/[?#]/, 1)[0] === '/ide') {
    return `/mobile-workspace?redirect=${encodeURIComponent(to)}`;
  }
  return to;
}

function friendlyError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'The Google window was closed before sign-in finished. Try again.';
  if (code === 'auth/popup-blocked') return 'Your browser blocked the Google pop-up. Allow pop-ups for this site and try again.';
  if (code.startsWith('auth/api-key') || code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
    return 'Sign-in is not configured on this server: the Firebase keys are missing.';
  }
  if (code === 'auth/unauthorized-domain') return 'This address is not authorised for sign-in in the Firebase project.';
  if (code === 'auth/network-request-failed') return 'Network error. Check your connection and try again.';
  return (err as { message?: string })?.message || 'Failed to sign in. Please try again.';
}

type Stage = 'in' | 'window' | 'granted' | 'touch' | 'out';

export function HandsTransition({
  active,
  redirect = null,
  onCancel,
}: {
  active: boolean;
  /** where to go after sign-in, like the old /login?redirect= */
  redirect?: string | null;
  onCancel?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [stage, setStage] = useState<Stage>('in');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState<string>('');
  const [winSize, setWinSize] = useState({ w: 440, h: 330 });

  // animation state shared with the rAF loop
  const stageRef = useRef<Stage>('in');
  const stageAt = useRef(0);
  const destRef = useRef('/ide');
  const holdGapRef = useRef(0);

  const go = useCallback((s: Stage) => {
    stageRef.current = s;
    stageAt.current = performance.now();
    setStage(s);
  }, []);

  useEffect(() => {
    router.prefetch('/ide');
    samplePoints().catch(() => {});
  }, [router]);

  // reset whenever it is opened
  useEffect(() => {
    if (!active) return;
    setBusy(false);
    setError(null);
    setWho('');
    go('in');
  }, [active, go]);

  const finish = useCallback(async (u: User) => {
    const dest = await destinationFor(u, redirect);
    destRef.current = dest;
    router.prefetch(dest.split(/[?#]/, 1)[0]);
    setWho(u.displayName || u.email?.split('@')[0] || 'there');
    go('granted');
    window.setTimeout(() => go('touch'), 1150);
  }, [go, redirect, router]);

  // already signed in: show the session in the window, then continue on its own
  useEffect(() => {
    if (!active || stage !== 'window' || authLoading || !user || busy) return;
    const t = window.setTimeout(() => { finish(user); }, 900);
    return () => window.clearTimeout(t);
  }, [active, stage, authLoading, user, busy, finish]);

  const login = async () => {
    setBusy(true);
    setError(null);
    try {
      const u = await signInWithGoogle();
      if (!u) throw new Error('Sign-in did not return an account.');
      await finish(u);
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  };

  const useAnother = async () => {
    setBusy(true);
    try { await signOut(auth); } finally { setBusy(false); }
  };

  const cancel = useCallback(() => {
    if (stageRef.current === 'touch' || stageRef.current === 'granted' || stageRef.current === 'out') return;
    go('out');
  }, [go]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) cancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, busy, cancel]);

  // canvas loop
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let cancelled = false;
    let navigated = false;
    let cancelledOut = false;
    const flashEl = flashRef.current;

    (async () => {
      const { pts, w: iw, h: ih } = await samplePoints();
      if (cancelled) return;
      const canvas = canvasRef.current!;
      const ctx = canvas.getContext('2d')!;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const vw = window.innerWidth, vh = window.innerHeight;
      canvas.width = vw * dpr; canvas.height = vh * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const css = getComputedStyle(document.documentElement);
      const ink = css.getPropertyValue('--ink').trim() || '#fff';
      const accent = css.getPropertyValue('--accent').trim() || '#fff';
      const pulse = css.getPropertyValue('--pulse').trim() || '#fff';

      const scale = Math.min((vw * 0.96) / iw, (vh * 0.7) / ih);
      const ox = vw / 2 - SPLIT_X * scale;
      const oy = vh / 2 - TOUCH_Y * scale;
      const dot = Math.max(1.2, scale * 0.95);
      const touchX = vw / 2, touchY = vh / 2;

      // window between the hands; the fingertips reach a little way into it
      const ww = Math.min(440, vw - 32);
      const wh = Math.min(340, vh - 120);
      setWinSize({ w: ww, h: wh });
      const holdGap = Math.max(0, ww / 2 - 72);
      holdGapRef.current = holdGap;

      const T_SLIDE = 1150;
      const T_TOUCH = 520, T_SPARK = 420, T_FLASH = 620;
      const T_OUT = 650;

      let windowShown = false;
      stageAt.current = performance.now();
      const start = stageAt.current;

      const frame = (now: number) => {
        const st = stageRef.current;
        const ts = now - stageAt.current;
        ctx.clearRect(0, 0, vw, vh);

        // how far apart the hands sit right now (per side)
        let gap = holdGap;
        let touchK = 0;
        if (st === 'touch') {
          touchK = easeInOut(clamp01(ts / T_TOUCH));
          gap = holdGap * (1 - touchK);
        }
        let outK = 0;
        if (st === 'out') outK = easeInOut(clamp01(ts / T_OUT));

        // hands
        ctx.fillStyle = ink;
        const tIn = now - start;
        const breathe = st === 'window' ? Math.sin(now / 520) * 3 : 0;
        for (const p of pts) {
          const local = clamp01((tIn - p.d * 160) / T_SLIDE);
          const e = easeOut(local) * (1 - outK);
          const travel = (1 - e) * vw * 0.75 * p.side;
          const scatter = Math.pow(1 - e, 2) * 46;
          const x = ox + p.x * scale + travel + p.side * (gap + breathe) + p.jx * scatter;
          const y = oy + p.y * scale + p.jy * scatter;
          ctx.globalAlpha = p.a * (0.35 + 0.65 * e);
          ctx.fillRect(x, y, dot, dot);
        }

        // the window unfolds just before the fingertips would meet
        if (st === 'in' && !windowShown && tIn > T_SLIDE * 0.78) {
          windowShown = true;
          stageRef.current = 'window';
          stageAt.current = now;
          setStage('window');
        }

        // spark when they touch
        if (st === 'touch' && ts > T_TOUCH - 80) {
          const s = clamp01((ts - (T_TOUCH - 80)) / (T_SPARK + 80));
          const glow = ctx.createRadialGradient(touchX, touchY, 0, touchX, touchY, 26 + s * 70);
          glow.addColorStop(0, pulse);
          glow.addColorStop(0.25, accent);
          glow.addColorStop(1, 'transparent');
          ctx.globalAlpha = 0.9 * Math.min(1, s * 2);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(touchX, touchY, 26 + s * 70, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = accent;
          for (let r = 0; r < 3; r++) {
            const rp = s * 1.4 - r * 0.25;
            if (rp <= 0 || rp > 1) continue;
            ctx.globalAlpha = (1 - rp) * 0.8;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(touchX, touchY, 10 + rp * 160, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = pulse;
          for (let k = 0; k < 18; k++) {
            const ang = (k / 18) * Math.PI * 2 + k;
            const rr = s * (60 + (k % 5) * 22);
            ctx.globalAlpha = (1 - s) * 0.9;
            ctx.fillRect(touchX + Math.cos(ang) * rr, touchY + Math.sin(ang) * rr, 2.2, 2.2);
          }
        }
        ctx.globalAlpha = 1;

        // flash that opens the workspace
        if (st === 'touch' && ts > T_TOUCH + T_SPARK && flashRef.current) {
          const f = easeInOut(clamp01((ts - T_TOUCH - T_SPARK) / T_FLASH));
          flashRef.current.style.clipPath = `circle(${f * Math.hypot(vw, vh)}px at 50% 50%)`;
          if (f > 0.85 && !navigated) {
            navigated = true;
            try { sessionStorage.setItem('ow_entry', 'hands'); } catch { /* ignore */ }
            router.push(destRef.current);
          }
        }

        if (st === 'out' && ts > T_OUT && !cancelledOut) {
          cancelledOut = true;
          onCancel?.();
          return;
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (flashEl) flashEl.style.clipPath = 'circle(0px at 50% 50%)';
    };
  }, [active, onCancel, router]);

  if (!active) return null;

  const showWindow = stage === 'window' || stage === 'granted';
  const caption =
    stage === 'in' ? 'Reaching for the workspace…'
      : stage === 'window' ? (user && !authLoading ? 'Session found' : 'Identify yourself to connect')
        : stage === 'granted' ? 'Access granted'
          : stage === 'touch' ? 'Connecting you to the workspace…'
            : 'Closing…';

  return (
    <div
      className={`fixed inset-0 z-[300] transition-opacity duration-500 ${stage === 'out' ? 'opacity-0' : 'opacity-100'} animate-[ow-fade-in_.35s_ease_both]`}
      aria-live="polite"
    >
      <div className="absolute inset-0 bg-canvas" />
      <div className="absolute inset-0 ow-dots-bg opacity-40" />

      {/* program window between the hands */}
      <AnimatePresence>
        {showWindow && (
          <motion.div
            key="win"
            role="dialog"
            aria-modal="true"
            aria-label="Sign in to Openwell"
            className="absolute left-1/2 top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2"
            style={{ width: winSize.w, minHeight: winSize.h, display: 'flex' }}
            initial={{ clipPath: 'inset(49.6% 50% 49.6% 50%)' }}
            animate={{ clipPath: ['inset(49.6% 50% 49.6% 50%)', 'inset(49.6% 0% 49.6% 0%)', 'inset(0% 0% 0% 0%)'] }}
            exit={{ clipPath: ['inset(0% 0% 0% 0%)', 'inset(49.6% 0% 49.6% 0%)', 'inset(49.6% 50% 49.6% 50%)'] }}
            transition={{ duration: 0.62, times: [0, 0.45, 1], ease: [0.65, 0, 0.35, 1] }}
          >
            <LoginWindow
              stage={stage}
              busy={busy}
              error={error}
              who={who}
              sessionUser={!authLoading ? user : null}
              checking={authLoading}
              onLogin={login}
              onUseAnother={useAnother}
              onClose={cancel}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* hands are drawn over the window so the fingertips reach into it */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-[2] h-full w-full" />

      <div className="pointer-events-none absolute bottom-10 left-0 right-0 z-[3] text-center ow-label text-muted">{caption}</div>
      <div ref={flashRef} className="pointer-events-none absolute inset-0 z-[4] bg-canvas-2" style={{ clipPath: 'circle(0px at 50% 50%)' }}>
        <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 50%, var(--accent-soft), transparent 60%)' }} />
      </div>
    </div>
  );
}

/* ───────────────────────── window contents ───────────────────────── */

function LoginWindow({
  stage, busy, error, who, sessionUser, checking, onLogin, onUseAnother, onClose,
}: {
  stage: Stage;
  busy: boolean;
  error: string | null;
  who: string;
  sessionUser: User | null;
  checking: boolean;
  onLogin: () => void;
  onUseAnother: () => void;
  onClose: () => void;
}) {
  const granted = stage === 'granted';
  return (
    <div className="relative flex w-full flex-1 flex-col border-[1.5px] border-ink/80 bg-canvas/80 text-ink shadow-[0_0_0_1px_var(--line),0_30px_80px_-20px_rgba(0,0,0,.6)] backdrop-blur-[2px]">
      {/* title bar */}
      <div className="flex h-7 shrink-0 items-center justify-between border-b-[1.5px] border-ink/80 px-2.5">
        <span className="font-tech text-[11px] font-semibold uppercase tracking-[0.22em]">Openwell.exe</span>
        <div className="flex items-center gap-1">
          <span aria-hidden className="grid h-3.5 w-3.5 place-items-center border border-ink/70"><span className="mt-1.5 h-px w-1.5 bg-ink" /></span>
          <span aria-hidden className="grid h-3.5 w-3.5 place-items-center border border-ink/70"><span className="h-1.5 w-1.5 border border-ink" /></span>
          <button
            type="button"
            onClick={onClose}
            disabled={busy || granted}
            title="Close (Esc)"
            aria-label="Close sign-in"
            className="grid h-3.5 w-3.5 place-items-center border border-ink/70 text-[9px] leading-none hover:bg-ink hover:text-canvas disabled:opacity-40 cursor-pointer"
          >
            ×
          </button>
        </div>
      </div>

      {/* body: a grid that draws itself in */}
      <div className="relative flex-1 overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0 animate-[ow-fade-in_1s_.35s_ease_both]"
          style={{
            backgroundImage: 'linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
            backgroundPosition: 'center',
            maskImage: 'radial-gradient(ellipse at center, transparent 30%, #000 85%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, transparent 30%, #000 85%)',
          }}
        />
        <div aria-hidden className="ow-win-scan absolute inset-x-0 h-10" />

        <div className="relative flex h-full flex-col items-center justify-center px-12 py-6 text-center">
          <AnimatePresence mode="wait">
            {granted ? (
              <motion.div key="ok" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex w-full flex-col items-center">
                <OpenwellMark className="w-9 text-accent ow-glow" spin />
                <p className="mt-4 font-mono text-[11px] text-accent">&gt; access granted</p>
                <p className="mt-1 font-display text-xl font-light">Welcome, {who}</p>
                <div className="mt-5 h-1.5 w-48 overflow-hidden border border-ink/60">
                  <div className="h-full bg-accent animate-[ow-win-load_1s_ease-in-out_both]" />
                </div>
                <p className="mt-2 font-mono text-[10px] text-faint">opening workspace…</p>
              </motion.div>
            ) : (
              <motion.div key="form" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }} exit={{ opacity: 0 }} className="flex w-full max-w-[290px] flex-col items-center">
                <div className="w-full text-left font-mono text-[10.5px] leading-relaxed text-muted">
                  <p>&gt; handshake ........ <span className="text-accent">ok</span></p>
                  <p>
                    &gt; {checking ? 'checking session' : sessionUser ? 'session found' : 'awaiting identity'}
                    <span className="ml-0.5 inline-block h-3 w-1.5 translate-y-0.5 bg-accent animate-[ow-caret_1s_steps(1)_infinite]" />
                  </p>
                </div>

                {sessionUser ? (
                  <>
                    <p className="mt-5 font-display text-xl font-light">Welcome back</p>
                    <p className="mt-1 truncate text-sm text-muted">{sessionUser.email}</p>
                    <button type="button" onClick={onUseAnother} disabled={busy} className="mt-5 font-mono text-[10.5px] text-faint underline-offset-4 hover:text-ink hover:underline disabled:opacity-40 cursor-pointer">
                      not you? use another account
                    </button>
                  </>
                ) : (
                  <>
                    <p className="mt-5 font-display text-xl font-light">Sign in to the workspace</p>
                    <p className="mt-1.5 text-[12.5px] leading-snug text-muted">Your boards, chats and builds sync to your Openwell account.</p>

                    {error && (
                      <p role="alert" className="mt-3 w-full border border-red-500/50 bg-red-500/10 px-2.5 py-1.5 text-left text-[11.5px] leading-snug text-red-400">
                        {error}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={onLogin}
                      disabled={busy || checking}
                      data-mascot="love"
                      className="mt-4 flex w-full items-center justify-center gap-2.5 border-[1.5px] border-ink/80 bg-surface px-4 py-2.5 text-sm font-medium transition-all hover:-translate-y-0.5 hover:bg-accent hover:text-accent-ink hover:shadow-[3px_3px_0_var(--ink)] active:translate-y-0 active:shadow-none disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? (
                        <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                        </svg>
                      )}
                      {busy ? 'Waiting for Google…' : 'Continue with Google'}
                    </button>
                    <p className="mt-3 text-[10.5px] leading-snug text-faint">
                      By continuing you agree to the <Link href="/terms" className="underline underline-offset-2 hover:text-ink">Terms</Link> and <Link href="/privacy" className="underline underline-offset-2 hover:text-ink">Privacy Policy</Link>.
                    </p>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* status bar */}
      <div className="flex h-6 shrink-0 items-center justify-between border-t-[1.5px] border-ink/80 px-2.5 font-mono text-[9.5px] uppercase tracking-wider text-faint">
        <span>secure · google sign-in</span>
        <span>esc to close</span>
      </div>
    </div>
  );
}
