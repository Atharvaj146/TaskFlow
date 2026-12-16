'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/components/providers/auth';
import { useSlow } from '@/lib/hooks';
import { GithubIcon as Github, Logo } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

export function useProviders() {
  return useQuery({
    queryKey: ['providers'],
    queryFn: () => api<{ github: boolean; demo: boolean }>('/auth/providers', { skipAuthRetry: true }),
    staleTime: Infinity,
  });
}

/** Only ever redirect inside this site: rejects `//host`, `/\\host`, control characters and absolute URLs. */
export function safeNext(value: string | null | undefined, fallback = '/dashboard') {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value)) return fallback;
  try {
    const base = 'http://taskflow.invalid';
    const url = new URL(value, base);
    return url.origin === base ? url.pathname + url.search + url.hash : fallback;
  } catch {
    return fallback;
  }
}

const OAUTH_ERRORS: Record<string, string> = {
  github_disabled: 'GitHub sign-in is not available right now.',
  github_state: 'The GitHub sign-in expired or was opened in another tab. Please try again.',
  github_token: 'GitHub did not complete the sign-in. Please try again.',
  github_email: 'Your GitHub account needs a verified email address.',
  github_email_taken:
    'An account with your GitHub email already exists. Sign in with your password, then connect GitHub from account settings.',
  github_failed: 'GitHub sign-in failed. Please try again.',
};

const WAKING = 'Waking up the free-tier server — the first request can take up to a minute.';

export function DemoButton({ className, size = 'lg' }: { className?: string; size?: 'md' | 'lg' }) {
  const { startDemo, user } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const slow = useSlow(busy);
  return (
    <div className={className}>
      <Button
        size={size}
        variant="secondary"
        className="w-full justify-center"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            // Already in a sandbox: reopen it instead of creating another one.
            if (user?.isDemo) {
              router.push('/dashboard');
              return;
            }
            if (user && !window.confirm(`Starting the demo signs you out of ${user.name}'s account. Continue?`)) {
              setBusy(false);
              return;
            }
            const { workspaceId } = await startDemo();
            router.push(`/w/${workspaceId}`);
          } catch (err) {
            setError(err instanceof ApiError && err.status === 429 ? 'Too many demos from your network. Try again in an hour.' : errorMessage(err));
            setBusy(false);
          }
        }}
      >
        {!busy && <FlaskConical className="h-4 w-4" />} Try the live demo
      </Button>
      {error && <p className="mt-2 text-center text-xs text-danger">{error}</p>}
      {slow && !error && <p className="mt-2 text-center text-xs text-muted-foreground">{WAKING}</p>}
    </div>
  );
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { login, register, user } = useAuth();
  const inDemo = Boolean(user?.isDemo);
  const { data: providers } = useProviders();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const oauthError = params.get('error');
  const [error, setError] = useState<ApiError | null>(
    oauthError ? new ApiError(OAUTH_ERRORS[oauthError] ?? 'Sign-in failed. Please try again.', 400) : null
  );
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const slow = useSlow(busy && !done);

  useEffect(() => {
    if (user && !user.isDemo) router.replace(next);
  }, [user, router, next]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Signing in from the demo: the server ends the sandbox session in the same step,
      // so a mistyped password never loses the demo.
      if (mode === 'login') await login(email, password);
      else await register(name, email, password);
      setDone(true);
      router.replace(next);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(errorMessage(err), 0));
      setBusy(false);
    }
  };

  const isLogin = mode === 'login';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[340px]">
        <Link href="/" className="mb-8 inline-flex items-center gap-2 text-sm font-semibold">
          <Logo /> TaskFlow
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">{isLogin ? 'Welcome back' : 'Create your account'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isLogin ? 'Sign in to pick up where your team left off.' : 'Free, open source, and no credit card.'}
        </p>

        {inDemo && (
          <div className="mt-5 rounded-md border border-dashed bg-card p-3 text-sm text-muted-foreground">
            You&apos;re exploring the demo. {isLogin ? 'Signing in' : 'Creating an account'} ends the sandbox session.{' '}
            <Link href="/dashboard" className="font-medium text-foreground underline-offset-4 hover:underline">
              Back to the demo
            </Link>
          </div>
        )}

        <div className="mt-6 space-y-2">
          {providers?.github && (
            <Button size="lg" variant="primary" className="w-full justify-center" onClick={() => (window.location.href = `/api/auth/github?next=${encodeURIComponent(next)}`)}>
              <Github className="h-4 w-4" /> Continue with GitHub
            </Button>
          )}
          {providers?.demo !== false && !inDemo && <DemoButton />}
        </div>

        <div className="my-6 flex items-center gap-3 text-2xs uppercase tracking-wide text-muted-foreground">
          <span className="h-px flex-1 bg-border" /> or with email <span className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={submit} className="space-y-3.5">
          {!isLogin && (
            <Field label="Name" htmlFor="name" error={error?.field('name')}>
              <Input id="name" autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          <Field label="Email" htmlFor="email" error={error?.field('email')}>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field
            label="Password"
            htmlFor="password"
            error={error?.field('password')}
            hint={isLogin ? undefined : 'At least 8 characters, with a letter and a number.'}
          >
            <Input
              id="password"
              type="password"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              required
              minLength={isLogin ? 1 : 8}
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && !error.details && <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{error.message}</p>}
          <Button type="submit" size="lg" variant={providers?.github ? 'secondary' : 'primary'} className="w-full justify-center" loading={busy}>
            {done ? 'Opening your workspace…' : isLogin ? 'Sign in' : 'Create account'}
          </Button>
          {slow && <p className="text-center text-xs text-muted-foreground">{WAKING}</p>}
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {isLogin ? 'New to TaskFlow? ' : 'Already have an account? '}
          <Link
            href={`${isLogin ? '/register' : '/login'}${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            {isLogin ? 'Create an account' : 'Sign in'}
          </Link>
        </p>
      </div>
    </main>
  );
}
