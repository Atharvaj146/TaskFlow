'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/lib/api';
import { qk } from '@/lib/queries';
import type { Project, Workspace } from '@/lib/types';
import { slugify } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';

export function CreateWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { workspace } = await api<{ workspace: Workspace }>('/workspaces', {
        method: 'POST',
        body: { name, slug: slug || slugify(name) },
      });
      await qc.invalidateQueries({ queryKey: qk.workspaces });
      onOpenChange(false);
      setName('');
      setSlug('');
      router.push(`/w/${workspace.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(errorMessage(err), 0));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Create a workspace" description="Workspaces hold your team's projects, labels and members.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Name" htmlFor="ws-name" error={error?.field('name')}>
            <Input
              id="ws-name"
              autoFocus
              required
              maxLength={100}
              value={name}
              placeholder="Acme Inc."
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
            />
          </Field>
          <Field label="URL slug" htmlFor="ws-slug" error={error?.field('slug')} hint="Lowercase letters, numbers and dashes.">
            <Input
              id="ws-slug"
              required
              value={slug}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
            />
          </Field>
          {error && !error.details && <p className="text-sm text-danger">{error.message}</p>}
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              Create workspace
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateProjectDialog({
  workspaceId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const suggested = name.replace(/[^a-zA-Z]/g, '').slice(0, 4).toUpperCase();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { project } = await api<{ project: Project }>(`/workspaces/${workspaceId}/projects`, {
        method: 'POST',
        body: { name, description: description || undefined, key: key || undefined },
      });
      await qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
      onOpenChange(false);
      setName('');
      setKey('');
      setDescription('');
      router.push(`/w/${workspaceId}/p/${project.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(errorMessage(err), 0));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New project">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-[1fr_96px] gap-3">
            <Field label="Name" htmlFor="p-name" error={error?.field('name')}>
              <Input id="p-name" autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Mobile app" />
            </Field>
            <Field label="Key" htmlFor="p-key" error={error?.field('key')}>
              <Input
                id="p-key"
                value={key}
                maxLength={6}
                placeholder={suggested || 'APP'}
                className="font-mono uppercase"
                onChange={(e) => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              />
            </Field>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">
            Tasks get IDs like <span className="font-mono">{(key || suggested || 'APP') + '-12'}</span>. Mention them in a pull request to link it.
          </p>
          <Field label="Description" htmlFor="p-desc">
            <Textarea id="p-desc" rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
          </Field>
          {error && !error.details && <p className="text-sm text-danger">{error.message}</p>}
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Confirmation dialog for destructive actions, optionally requiring the user to type a word. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Delete',
  requireText,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  requireText?: string;
  onConfirm: () => Promise<unknown>;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  // However it closes (Cancel, Escape, success), the next opening starts empty.
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title={title} description={description}>
        {requireText && (
          <Field label={`Type "${requireText}" to confirm`}>
            <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
          </Field>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={Boolean(requireText) && typed !== requireText}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onOpenChange(false);
              } catch (err) {
                toast.error(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
