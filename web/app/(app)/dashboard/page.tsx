'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { LAST_WORKSPACE_KEY } from '@/lib/hooks';
import { qk, useWorkspaces } from '@/lib/queries';
import type { Workspace } from '@/lib/types';
import { slugify } from '@/lib/utils';
import { useAuth } from '@/components/providers/auth';
import { Logo } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

/** Sends people to their last workspace, or walks a brand-new user through creating one. */
export default function DashboardPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, logout } = useAuth();
  const { data: workspaces, isLoading } = useWorkspaces();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!workspaces?.length) return;
    const last = localStorage.getItem(LAST_WORKSPACE_KEY);
    const target = workspaces.find((w) => w.id === last) ?? workspaces[0]!;
    router.replace(`/w/${target.id}`);
  }, [workspaces, router]);

  if (isLoading || workspaces?.length) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Logo className="h-6 w-6 animate-pulse opacity-60" />
      </div>
    );
  }

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const suffix = Math.random().toString(36).slice(2, 6);
      const { workspace } = await api<{ workspace: Workspace }>('/workspaces', {
        method: 'POST',
        // The server caps slugs at 50 characters: 45 + '-' + 4.
        body: { name, slug: `${slugify(name).slice(0, 45).replace(/-+$/, '') || 'team'}-${suffix}` },
      });
      await qc.invalidateQueries({ queryKey: qk.workspaces });
      router.replace(`/w/${workspace.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <Logo className="mb-6 h-7 w-7" />
        <h1 className="text-xl font-semibold tracking-tight">Welcome, {user?.name.split(' ')[0]}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Create a workspace for your team. You can invite people with a link once it&apos;s ready.
        </p>
        <form onSubmit={create} className="mt-6 space-y-4">
          <Field label="Workspace name" htmlFor="name" error={error}>
            <Input id="name" autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Inc." />
          </Field>
          <Button type="submit" variant="primary" className="w-full justify-center" loading={busy} disabled={!name.trim()}>
            Create workspace
          </Button>
        </form>
        <p className="mt-8 text-center text-xs text-muted-foreground">
          Signed in as {user?.email}.{' '}
          <button
            type="button"
            className="font-medium text-foreground underline-offset-4 hover:underline"
            onClick={async () => {
              await logout().catch(() => undefined);
              router.replace('/login');
            }}
          >
            Sign out
          </button>
        </p>
      </div>
    </main>
  );
}
