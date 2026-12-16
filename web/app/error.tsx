'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <Logo className="h-7 w-7" />
      <h1 className="mt-6 text-xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-1 max-w-xs text-sm text-muted-foreground">
        An unexpected error stopped this page. Try again, and if it keeps happening, reload.
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="secondary" onClick={reset}>
          Try again
        </Button>
        <Link
          href="/dashboard"
          className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm text-primary-foreground shadow-card hover:bg-primary/90"
        >
          Back to TaskFlow
        </Link>
      </div>
    </main>
  );
}
