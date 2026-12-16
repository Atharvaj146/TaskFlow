'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/providers/auth';
import { CommandPalette } from '@/components/app/command-palette';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/ui/atoms';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, unavailable, signedOutOnPurpose, retry } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading || user || unavailable) return;
    if (signedOutOnPurpose) {
      // Whoever signed out already navigates; never send the next person to the last one's page.
      return;
    }
    const here = window.location.pathname + window.location.search;
    router.replace(`/login?next=${encodeURIComponent(here)}`);
  }, [isLoading, user, unavailable, signedOutOnPurpose, router]);

  if (!user && unavailable) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <Logo className="h-6 w-6 opacity-60" />
        <p className="text-sm font-medium">Can&apos;t reach TaskFlow right now</p>
        <p className="max-w-xs text-sm text-muted-foreground">
          The server may be waking up or your connection dropped. Your session is safe.
        </p>
        <Button size="sm" variant="secondary" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Logo className="h-6 w-6 animate-pulse opacity-60" />
      </div>
    );
  }

  return (
    <>
      {children}
      <CommandPalette />
    </>
  );
}
