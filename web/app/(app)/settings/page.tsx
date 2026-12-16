'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { LAST_WORKSPACE_KEY } from '@/lib/hooks';
import type { User } from '@/lib/types';
import { useAuth } from '@/components/providers/auth';
import { ConfirmDialog } from '@/components/app/dialogs';
import { Row, Section, SettingsPage } from '@/components/app/settings';
import { Avatar, GithubIcon } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

export default function AccountSettings() {
  const { user, setUser, clearSession } = useAuth();
  const router = useRouter();
  const [back, setBack] = useState('/dashboard');
  const [name, setName] = useState(user?.name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [pwError, setPwError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const last = localStorage.getItem(LAST_WORKSPACE_KEY);
    if (last) setBack(`/w/${last}`);
  }, []);

  if (!user) return null;

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('profile');
    try {
      const res = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { name, avatarUrl: avatarUrl || null } });
      setUser(res.user);
      toast.success('Profile updated');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('password');
    setPwError(null);
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword: user.hasPassword ? current : undefined, newPassword: next } });
      setUser({ ...user, hasPassword: true });
      setCurrent('');
      setNext('');
      toast.success('Password updated. Other sessions were signed out.');
    } catch (err) {
      setPwError(err instanceof ApiError ? err : new ApiError(errorMessage(err), 0));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4 md:px-6">
        <Link href={back} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <h1 className="text-sm font-semibold">Account settings</h1>
      </header>
      <div className="min-h-0 flex-1">
        <SettingsPage>
          <Section title="Profile">
            <form onSubmit={saveProfile} className="space-y-4 p-4">
              <div className="flex items-center gap-4">
                <Avatar user={{ ...user, avatarUrl: avatarUrl || null, name }} size={48} />
                <div className="text-sm">
                  <p className="font-medium">{user.email}</p>
                  {user.githubLogin && (
                    <p className="mt-0.5 flex items-center gap-1 text-muted-foreground">
                      <GithubIcon className="h-3.5 w-3.5" /> Connected as @{user.githubLogin}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" htmlFor="name">
                  <Input id="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Avatar URL" htmlFor="avatar" hint="Optional link to an image">
                  <Input id="avatar" type="url" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" />
                </Field>
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="sm" variant="primary" loading={busy === 'profile'} disabled={!name.trim() || (name === user.name && (avatarUrl || null) === user.avatarUrl)}>
                  Save profile
                </Button>
              </div>
            </form>
          </Section>

          <Section title={user.hasPassword ? 'Password' : 'Set a password'} description={user.hasPassword ? undefined : user.githubLogin ? 'You sign in with GitHub. Add a password to also sign in with your email.' : 'Add a password so you can sign in with your email.'}>
            <form onSubmit={changePassword} className="space-y-4 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {user.hasPassword && (
                  <Field label="Current password" htmlFor="cur" error={pwError?.field('currentPassword')}>
                    <Input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
                  </Field>
                )}
                <Field label="New password" htmlFor="new" error={pwError?.field('newPassword')} hint="8+ characters with a letter and a number">
                  <Input id="new" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={next} onChange={(e) => setNext(e.target.value)} />
                </Field>
              </div>
              {pwError && !pwError.details && <p className="text-sm text-danger">{pwError.message}</p>}
              <div className="flex justify-end">
                <Button type="submit" size="sm" variant="primary" loading={busy === 'password'} disabled={next.length < 8 || (user.hasPassword && !current)}>
                  {user.hasPassword ? 'Change password' : 'Set password'}
                </Button>
              </div>
            </form>
          </Section>

          <Section title="Sessions">
            <Row title="Sign out everywhere" description="Ends every session on every device, including this one.">
              <Button
                size="sm"
                loading={busy === 'sessions'}
                onClick={async () => {
                  setBusy('sessions');
                  try {
                    await api('/auth/logout-all', { method: 'POST' });
                    clearSession();
                    router.replace('/login');
                  } catch (err) {
                    toast.error(errorMessage(err));
                    setBusy(null);
                  }
                }}
              >
                Sign out everywhere
              </Button>
            </Row>
          </Section>

          <Section title="Danger zone" danger>
            <Row title="Delete account" description="Your name and email are erased. Tasks and comments you wrote stay, credited to “Deleted user”. Transfer or delete workspaces you own and share first.">
              <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete account
              </Button>
            </Row>
          </Section>
        </SettingsPage>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete your account?"
        description="This cannot be undone."
        requireText="DELETE"
        confirmLabel="Delete account"
        onConfirm={async () => {
          await api('/auth/me', { method: 'DELETE', body: { confirm: 'DELETE' } });
          localStorage.removeItem(LAST_WORKSPACE_KEY);
          // The server already ended every session and cleared the cookie.
          clearSession();
          router.replace('/');
        }}
      />
    </div>
  );
}
