'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { ROLE_HINT, ROLE_LABEL } from '@/lib/constants';
import { qk } from '@/lib/queries';
import type { Role } from '@/lib/types';
import { useAuth } from '@/components/providers/auth';
import { Logo, Skeleton } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';

interface InvitePreview {
  workspace: { id: string; name: string; memberCount: number };
  role: Role;
  invitedBy: string;
  expiresAt: string;
  valid: boolean;
  reason: string | null;
}

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { user, isLoading: authLoading } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data: invite, isLoading, error: loadError } = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<{ invite: InvitePreview }>(`/invites/${token}`, { skipAuthRetry: true }).then((r) => r.invite),
    retry: false,
  });

  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      const { workspaceId } = await api<{ workspaceId: string }>(`/invites/${token}/accept`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: qk.workspaces });
      router.replace(`/w/${workspaceId}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const next = encodeURIComponent(`/invite/${token}`);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-lg border bg-card p-6 shadow-card">
        <Logo className="h-6 w-6" />
        {isLoading || authLoading ? (
          <div className="mt-6 space-y-2">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-full" />
          </div>
        ) : loadError || !invite ? (
          <>
            <h1 className="mt-5 text-lg font-semibold">Invite not found</h1>
            <p className="mt-1 text-sm text-muted-foreground">Check the link, or ask for a new one.</p>
          </>
        ) : !invite.valid ? (
          <>
            <h1 className="mt-5 text-lg font-semibold">This invite can&apos;t be used</h1>
            <p className="mt-1 text-sm text-muted-foreground">{invite.reason}. Ask {invite.invitedBy} for a new link.</p>
          </>
        ) : (
          <>
            <p className="mt-5 text-sm text-muted-foreground">{invite.invitedBy} invited you to join</p>
            <h1 className="mt-1 text-lg font-semibold">{invite.workspace.name}</h1>
            <p className="mt-3 rounded-md bg-muted px-3 py-2 text-sm">
              <span className="font-medium">{ROLE_LABEL[invite.role]}</span>
              <span className="text-muted-foreground"> — {ROLE_HINT[invite.role]}</span>
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {invite.workspace.memberCount} member{invite.workspace.memberCount === 1 ? '' : 's'} already
            </p>
            {error && <p className="mt-3 text-sm text-danger">{error}</p>}
            <div className="mt-6 space-y-2">
              {user ? (
                <>
                  <Button variant="primary" size="lg" className="w-full justify-center" loading={busy} onClick={accept}>
                    Join as {user.name}
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">Signed in as {user.email}</p>
                </>
              ) : (
                <>
                  <Button variant="primary" size="lg" className="w-full justify-center" onClick={() => router.push(`/register?next=${next}`)}>
                    Create an account to join
                  </Button>
                  <p className="text-center text-sm text-muted-foreground">
                    Have an account?{' '}
                    <Link href={`/login?next=${next}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                      Sign in
                    </Link>
                  </p>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
