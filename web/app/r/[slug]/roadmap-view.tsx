'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ChevronUp, MessageSquarePlus } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Roadmap, RoadmapItem } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';
import { LabelPill, Logo, StatusIcon } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';

const COLUMNS = [
  { key: 'planned', title: 'Planned', status: 'TODO' },
  { key: 'inProgress', title: 'In progress', status: 'IN_PROGRESS' },
  { key: 'shipped', title: 'Shipped', status: 'DONE' },
] as const;

export function RoadmapView({ slug, initial }: { slug: string; initial: Roadmap }) {
  const [data, setData] = useState(initial);
  const [voted, setVoted] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  // Voting waits for this first call: it also sets the visitor cookie, so a quick
  // first click can't mint a second identity and double-vote.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    api<{ taskIds: string[] }>(`/public/roadmaps/${slug}/my-votes`, { skipAuthRetry: true })
      .then((r) => setVoted(new Set(r.taskIds)))
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, [slug]);

  const vote = async (item: RoadmapItem) => {
    const has = voted.has(item.id);
    setPending(item.id);
    try {
      const res = await api<{ votes: number; voted: boolean }>(`/public/roadmaps/${slug}/tasks/${item.id}/vote`, {
        method: has ? 'DELETE' : 'POST',
        skipAuthRetry: true,
      });
      setVoted((prev) => {
        const next = new Set(prev);
        if (res.voted) next.add(item.id);
        else next.delete(item.id);
        return next;
      });
      setData((d) => ({
        ...d,
        columns: Object.fromEntries(
          Object.entries(d.columns).map(([k, items]) => [k, items.map((i) => (i.id === item.id ? { ...i, votes: res.votes } : i))])
        ) as Roadmap['columns'],
      }));
    } catch (err) {
      toast.error(err instanceof ApiError && err.status === 429 ? 'Slow down a little — try again in a minute.' : errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  const { roadmap, columns } = data;

  return (
    <div className="min-h-screen bg-subtle">
      <header className="border-b bg-background">
        <div className="mx-auto max-w-6xl px-5 pb-8 pt-10">
          <p className="text-sm text-muted-foreground">{roadmap.workspaceName}</p>
          <div className="mt-1 flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{roadmap.name} roadmap</h1>
              {roadmap.description && <p className="mt-2 max-w-2xl text-muted-foreground">{roadmap.description}</p>}
            </div>
            {roadmap.acceptFeedback && (
              <Button variant="primary" onClick={() => setFeedbackOpen(true)}>
                <MessageSquarePlus className="h-4 w-4" /> Suggest a feature
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-5 py-8 md:grid-cols-3">
        {COLUMNS.map((col) => {
          const items = columns[col.key];
          return (
            <section key={col.key}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-medium">
                <StatusIcon status={col.status} /> {col.title}
                <span className="text-xs text-muted-foreground">{items.length}</span>
              </h2>
              <ul className="space-y-2">
                {items.map((item) => {
                  const mine = voted.has(item.id);
                  return (
                    <li key={item.id} className="flex gap-3 rounded-lg border bg-card p-3 shadow-card">
                      {col.key !== 'shipped' ? (
                        <button
                          onClick={() => vote(item)}
                          disabled={!ready || pending === item.id}
                          aria-pressed={mine}
                          aria-label={mine ? `Remove your vote for ${item.title}` : `Vote for ${item.title}`}
                          className={cn(
                            'flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-md border text-xs transition-colors',
                            mine ? 'border-accent/50 bg-accent/10 text-accent' : 'text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                          )}
                        >
                          <ChevronUp className="h-4 w-4" />
                          <span className="tabular font-semibold">{item.votes}</span>
                        </button>
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium leading-snug">{item.title}</p>
                        {item.description && <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{item.description}</p>}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {item.labels.map((l) => (
                            <LabelPill key={l.id} label={l} />
                          ))}
                          {col.key === 'shipped' && item.completedAt && <span className="text-2xs text-muted-foreground">Shipped {formatDate(item.completedAt)}</span>}
                        </div>
                      </div>
                    </li>
                  );
                })}
                {!items.length && <li className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing here yet.</li>}
              </ul>
            </section>
          );
        })}
      </main>

      <footer className="mx-auto flex max-w-6xl items-center gap-2 px-5 pb-10 text-xs text-muted-foreground">
        <Logo className="h-4 w-4" /> Roadmap by{' '}
        <Link href="/" className="font-medium hover:text-foreground">
          TaskFlow
        </Link>
      </footer>

      <FeedbackDialog slug={slug} open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </div>
  );
}

function FeedbackDialog({ slug, open, onOpenChange }: { slug: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [name, setName] = useState('');
  const [website, setWebsite] = useState(''); // honeypot: humans never see or fill this
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/public/roadmaps/${slug}/feedback`, {
        method: 'POST',
        body: { title, body: body || undefined, name: name || undefined, website: website || undefined },
        skipAuthRetry: true,
      });
      toast.success('Thanks! The team will review your suggestion.');
      setTitle('');
      setBody('');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError && err.status === 429 ? 'You have sent a lot of suggestions. Try again later.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Suggest a feature" description="Tell the team what would make this better for you.">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Idea" htmlFor="fb-title">
            <Input id="fb-title" autoFocus required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Export to CSV" />
          </Field>
          <Field label="Details" htmlFor="fb-body">
            <Textarea id="fb-body" rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Optional — what problem would it solve?" />
          </Field>
          <Field label="Your name" htmlFor="fb-name">
            <Input id="fb-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" />
          </Field>
          <input
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            name="website"
            className="absolute -left-[9999px] h-0 w-0 opacity-0"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={title.trim().length < 3}>
              Send suggestion
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
