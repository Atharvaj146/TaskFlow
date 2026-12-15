'use client';

import { useEffect, useState } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import * as D from '@radix-ui/react-dialog';
import { Menu as MenuIcon } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { LAST_WORKSPACE_KEY } from '@/lib/hooks';
import { useWorkspace } from '@/lib/queries';
import { Sidebar } from '@/components/app/sidebar';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/atoms';

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const { error } = useWorkspace(workspaceId);
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!error) localStorage.setItem(LAST_WORKSPACE_KEY, workspaceId);
  }, [workspaceId, error]);

  useEffect(() => setMobileOpen(false), [pathname]);

  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
    localStorage.removeItem(LAST_WORKSPACE_KEY);
    return (
      <EmptyState
        className="h-screen"
        title="Workspace not available"
        description="It may have been deleted, or you're no longer a member."
        action={
          <Button variant="primary" onClick={() => router.replace('/dashboard')}>
            Go to my workspaces
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <div className="hidden md:block">
        <Sidebar />
      </div>
      <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-black/30 md:hidden" />
          <D.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 animate-fade-in md:hidden">
            <D.Title className="sr-only">Navigation</D.Title>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          onClick={() => setMobileOpen(true)}
          className="absolute left-2 top-2.5 z-30 rounded-md p-1.5 text-muted-foreground hover:bg-muted md:hidden"
          aria-label="Open navigation"
        >
          <MenuIcon className="h-4 w-4" />
        </button>
        {children}
      </div>
    </div>
  );
}
