'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { HandsTransition } from '@/components/transition/HandsTransition';

/** Direct visits to /login (and protected pages) get the same hands + window sign-in. */
function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  let redirect = searchParams.get('redirect');
  if (typeof window !== 'undefined' && window.location.hash === '#pricing') redirect = '/#pricing';
  return <HandsTransition active redirect={redirect} onCancel={() => router.push('/')} />;
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <LoginContent />
    </Suspense>
  );
}
