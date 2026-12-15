'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/components/providers/auth';
import { CommandPalette } from '@/components/app/command-palette';
import { Logo } from '@/components/ui/atoms';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, user, router, pathname]);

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
