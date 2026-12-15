'use client';

import Link from 'next/link';
import { useAuth } from '@/components/providers/auth';

/** Header links on the landing page: signed-in people get straight back to their work. */
export function LandingNav() {
  const { user } = useAuth();
  if (user && !user.isDemo) {
    return (
      <Link href="/dashboard" className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
        Open app
      </Link>
    );
  }
  return (
    <>
      <Link href="/login" className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">
        Sign in
      </Link>
      <Link href="/register" className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
        Get started
      </Link>
    </>
  );
}
