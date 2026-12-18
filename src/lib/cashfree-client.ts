import type { User } from 'firebase/auth';

export type CashfreeMode = 'sandbox' | 'production';

function getFallbackMode(): CashfreeMode {
  return process.env.NEXT_PUBLIC_CASHFREE_ENV === 'PRODUCTION' ? 'production' : 'sandbox';
}

export async function preloadCashfreeSdk(): Promise<void> {
  if (typeof window === 'undefined') return;
  const { load } = await import('@cashfreepayments/cashfree-js');
  await load({ mode: getFallbackMode() });
}

export async function startCashfreeCheckout({
  user,
  planId,
}: {
  user: User;
  planId: string;
}): Promise<void> {
  const idToken = await user.getIdToken();
  const response = await fetch('/api/cashfree/create-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      planId,
      customerEmail: user.email || '',
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    payment_session_id?: string;
    order_id?: string;
    mode?: CashfreeMode;
    error?: string;
  };

  if (!response.ok || !data.payment_session_id) {
    throw new Error(data.error || `Failed to create payment session (HTTP ${response.status}).`);
  }

  const targetMode: CashfreeMode =
    data.mode === 'production' || data.mode === 'sandbox' ? data.mode : getFallbackMode();

  let cf: { checkout: (opts: { paymentSessionId: string; redirectTarget: string }) => Promise<any> } | null = null;
  if (typeof window !== 'undefined' && typeof (window as any).Cashfree === 'function') {
    cf = (window as any).Cashfree({ mode: targetMode });
  } else {
    const { load } = await import('@cashfreepayments/cashfree-js');
    cf = await load({ mode: targetMode });
  }

  if (!cf || typeof cf.checkout !== 'function') {
    throw new Error('Cashfree payment SDK could not be loaded. Please disable ad blockers or refresh and try again.');
  }

  const checkoutResult = await cf.checkout({
    paymentSessionId: data.payment_session_id,
    redirectTarget: '_self',
  });

  if (checkoutResult?.error) {
    const message =
      checkoutResult.error?.message ||
      checkoutResult.error?.errorText ||
      'Cashfree checkout could not open.';
    throw new Error(message);
  }
}
