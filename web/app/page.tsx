import Link from 'next/link';
import { ArrowRight, BarChart3, GitPullRequest, Globe, History, Keyboard, Zap } from 'lucide-react';
import { DemoButton } from '@/components/app/auth-form';
import { GithubIcon as Github, Logo } from '@/components/ui/atoms';

const REPO = 'https://github.com/Atharvaj146/TaskFlow';

const FEATURES = [
  {
    icon: History,
    title: 'Time travel',
    body: 'Drag a slider and watch your board rebuild itself at any moment in its history. Every change is an event, so nothing is ever lost.',
  },
  {
    icon: BarChart3,
    title: 'Flow insights',
    body: 'Cycle time, lead time, throughput and a cumulative flow diagram, computed in SQL from the same event log. Spot the bottleneck column at a glance.',
  },
  {
    icon: GitPullRequest,
    title: 'GitHub automation',
    body: 'Mention APP-42 in a pull request and the task moves to In review. Merge it and it moves to Done. Signed webhooks, processed exactly once.',
  },
  {
    icon: Globe,
    title: 'Public roadmap',
    body: 'Publish a read-only roadmap your users can vote on and send feedback to. Triage feedback into tasks with one click.',
  },
  {
    icon: Zap,
    title: 'Real-time by default',
    body: 'Every move, edit and comment syncs to everyone in the workspace instantly. Conflicting edits are detected, never silently overwritten.',
  },
  {
    icon: Keyboard,
    title: 'Built for the keyboard',
    body: 'Press ⌘K to jump anywhere, C to create a task, and @ to mention a teammate. Light and dark themes included.',
  },
];

function MiniCard({ k, title, tone }: { k: string; title: string; tone?: string }) {
  return (
    <div className="rounded-md border bg-card p-2.5 shadow-card">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${tone ?? 'bg-zinc-300 dark:bg-zinc-600'}`} />
        <span className="font-mono text-[10px] text-muted-foreground">{k}</span>
      </div>
      <p className="mt-1 text-[12px] leading-snug">{title}</p>
    </div>
  );
}

function BoardPreview() {
  const cols: Array<[string, Array<[string, string, string?]>]> = [
    ['Todo', [['APP-21', 'Onboarding checklist'], ['APP-24', 'Dark mode for settings'], ['APP-27', 'Export board as CSV']]],
    ['In progress', [['APP-18', 'Offline cache for tasks', 'bg-amber-500'], ['APP-22', 'Push notifications', 'bg-amber-500']]],
    ['In review', [['APP-15', 'OAuth with GitHub', 'bg-indigo-500']]],
    ['Done', [['APP-12', 'Realtime board sync', 'bg-emerald-500'], ['APP-9', 'Keyboard shortcuts', 'bg-emerald-500']]],
  ];
  return (
    <div className="relative mx-auto mt-14 max-w-5xl text-left">
      <div className="absolute -inset-x-10 -top-10 bottom-0 -z-10 bg-[radial-gradient(60%_60%_at_50%_0%,hsl(var(--accent)/0.12),transparent)]" />
      <div className="overflow-hidden rounded-xl border bg-subtle shadow-pop">
        <div className="flex h-9 items-center gap-1.5 border-b bg-card px-3">
          <span className="h-2.5 w-2.5 rounded-full bg-muted" />
          <span className="h-2.5 w-2.5 rounded-full bg-muted" />
          <span className="h-2.5 w-2.5 rounded-full bg-muted" />
          <span className="ml-3 font-mono text-[11px] text-muted-foreground">APP · Mobile app</span>
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
          {cols.map(([name, cards]) => (
            <div key={name} className="space-y-2">
              <p className="px-0.5 text-[11px] font-medium text-muted-foreground">
                {name} <span className="ml-1 opacity-70">{cards.length}</span>
              </p>
              {cards.map(([k, t, tone]) => (
                <MiniCard key={k} k={k} title={t} tone={tone} />
              ))}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t bg-card px-4 py-2.5">
          <History className="h-3.5 w-3.5 text-muted-foreground" />
          <div className="relative h-1 flex-1 rounded-full bg-muted">
            <div className="absolute inset-y-0 left-0 w-[68%] rounded-full bg-accent" />
            <div className="absolute -top-1.5 left-[68%] h-4 w-4 -translate-x-1/2 rounded-full border-2 border-accent bg-card shadow-card" />
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">Nov 28, 14:02</span>
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
            <Logo /> TaskFlow
          </Link>
          <nav className="hidden gap-5 text-sm text-muted-foreground sm:flex">
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href={REPO} className="hover:text-foreground" target="_blank" rel="noreferrer">
              Source
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/login" className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">
              Sign in
            </Link>
            <Link href="/register" className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-20 pt-20 text-center sm:pt-28">
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            className="mx-auto inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-card hover:text-foreground"
          >
            <Github className="h-3.5 w-3.5" /> Open source on GitHub
          </a>
          <h1 className="mx-auto mt-6 max-w-3xl text-balance text-4xl font-semibold tracking-tight sm:text-6xl">
            The project board that remembers everything.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-balance text-base text-muted-foreground sm:text-lg">
            Real-time Kanban for small teams, with time travel through your board&apos;s history, flow analytics, GitHub pull-request automation and public roadmaps.
          </p>
          <div className="mx-auto mt-8 flex max-w-md flex-col items-stretch justify-center gap-2 sm:flex-row">
            <DemoButton className="sm:w-56" />
            <Link
              href="/register"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-base font-medium text-primary-foreground shadow-card hover:bg-primary/90 sm:w-56"
            >
              Create a free account <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">The demo is a private, pre-filled sandbox. No sign-up needed.</p>
          <BoardPreview />
        </section>

        <section id="features" className="border-t bg-subtle">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <h2 className="max-w-lg text-2xl font-semibold tracking-tight">Everything a small team needs. Nothing it doesn&apos;t.</h2>
            <div className="mt-10 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <div key={title} className="bg-card p-6">
                  <Icon className="h-5 w-5 text-muted-foreground" />
                  <h3 className="mt-4 text-sm font-semibold">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">Under the hood</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                A TypeScript monorepo: a Next.js web app, and an Express API on PostgreSQL with Prisma. Socket.IO with a Redis adapter fans out live updates across instances. Every
                task change is appended to an event log inside the same transaction, which powers the audit trail, time travel and analytics.
              </p>
              <a href={REPO} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium hover:underline">
                Read the architecture notes <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
            <ul className="grid grid-cols-2 gap-2 text-sm">
              {['Next.js 14', 'React Query', 'Express 5', 'PostgreSQL', 'Prisma', 'Redis', 'Socket.IO', 'Zod', 'Jest + Supertest', 'GitHub Actions'].map((t) => (
                <li key={t} className="rounded-md border bg-card px-3 py-2 text-muted-foreground shadow-card">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-6 text-xs text-muted-foreground">
          <Logo className="h-4 w-4" /> TaskFlow
          <span className="ml-auto">
            <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-foreground">
              GitHub
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
