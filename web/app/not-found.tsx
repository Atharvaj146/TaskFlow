import Link from 'next/link';
import { Logo } from '@/components/ui/atoms';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <Logo className="h-7 w-7" />
      <p className="mt-6 font-mono text-xs text-muted-foreground">404</p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="mt-1 max-w-xs text-sm text-muted-foreground">The link may be broken, or the page was moved or deleted.</p>
      <div className="mt-6 flex gap-2">
        <Link
          href="/"
          className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-sm shadow-card hover:bg-muted"
        >
          Home
        </Link>
        <Link
          href="/dashboard"
          className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm text-primary-foreground shadow-card hover:bg-primary/90"
        >
          Open TaskFlow
        </Link>
      </div>
    </main>
  );
}
