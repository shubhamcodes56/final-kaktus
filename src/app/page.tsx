'use client';

import { useCallback, useState } from 'react';
import clsx from 'clsx';
import { OpenwellWordmark } from '@/components/brand/Logo';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';
import { FloppyCarousel } from '@/components/landing/FloppyCarousel';
import { Mascot } from '@/components/mascot/Mascot';
import { HandsTransition } from '@/components/transition/HandsTransition';
import { Deck, useDeck, type DeckSection } from '@/components/landing/Deck';
import { SignalField } from '@/components/landing/SignalField';
import {
  HeroSection, PlatformSection, WorkflowPricingSection, ContactSection, EnterButton,
} from '@/components/landing/Sections';

const NAV = [
  { label: 'Platform', index: 1 },
  { label: 'Workflow & Pricing', index: 2 },
  { label: 'Contact', index: 3 },
];

function TopBar({ onEnter }: { onEnter: () => void }) {
  const { index, goTo } = useDeck();
  return (
    <header className="fixed left-0 right-0 top-0 z-50 flex h-20 items-center justify-between px-5 md:px-10">
      <button type="button" onClick={() => goTo(0)} className="text-ink cursor-pointer" aria-label="Openwell Labs — home">
        <OpenwellWordmark />
      </button>

      <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-surface/60 p-1 backdrop-blur-md lg:flex">
        {NAV.map(n => (
          <button
            key={n.label}
            type="button"
            onClick={() => goTo(n.index)}
            className={clsx('rounded-full px-4 py-1.5 font-tech text-[12px] tracking-wide transition-colors cursor-pointer',
              index === n.index ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink')}
          >
            {n.label}
          </button>
        ))}
      </nav>

      <div className="flex items-center gap-3">
        {/* home: the spinning floppies pick the theme; other screens: the compact switcher */}
        <div className={clsx('transition-all duration-500', index === 0 ? 'lg:pointer-events-none lg:opacity-0' : 'opacity-100')}>
          <ThemeSwitcher />
        </div>
        <div
          className={clsx('absolute right-3 top-2 hidden transition-all duration-500 lg:block',
            index === 0 ? 'opacity-100' : 'pointer-events-none -translate-y-4 opacity-0')}
          title="Drag to spin, click a floppy to load its theme"
        >
          <FloppyCarousel compact scale={0.34} />
        </div>
        <div className={clsx('transition-all duration-500', index === 0 ? 'pointer-events-none translate-y-[-8px] opacity-0' : 'opacity-100')}>
          <EnterButton onEnter={onEnter} size="sm" className="hidden sm:inline-flex" />
        </div>
      </div>
    </header>
  );
}

export default function LandingPage() {
  const [entering, setEntering] = useState(false);
  const [section, setSection] = useState(0);
  const enter = useCallback(() => setEntering(true), []);
  const cancelEnter = useCallback(() => setEntering(false), []);

  const sections: DeckSection[] = [
    { id: 'home', label: 'Home', opaque: true, content: <HeroSection onEnter={enter} /> },
    { id: 'platform', label: 'Platform', content: <PlatformSection /> },
    { id: 'how', label: 'How it works · Pricing', content: <WorkflowPricingSection onEnter={enter} /> },
    { id: 'contact', label: 'Contact', content: <ContactSection onEnter={enter} /> },
  ];

  return (
    <main className="h-screen w-full overflow-hidden">
      <Deck
        sections={sections}
        onIndexChange={setSection}
        background={i => (
          <div className="absolute inset-0 bg-canvas-2">
            <SignalField section={i} />
            <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 80% 70% at 50% 45%, transparent 30%, var(--bg-2) 100%)' }} />
          </div>
        )}
        overlay={<TopBar onEnter={enter} />}
      />
      <Mascot enabled={!entering} />
      <HandsTransition active={entering} onCancel={cancelEnter} />
      <span className="sr-only" aria-live="polite">Section {section + 1}</span>
    </main>
  );
}
