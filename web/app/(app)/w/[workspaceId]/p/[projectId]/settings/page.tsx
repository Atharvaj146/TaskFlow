'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, CircleAlert, ExternalLink, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/components/providers/auth';
import { useMyRole } from '@/lib/hooks';
import { projectPath, qk, useFeedback, useGithub, useProject } from '@/lib/queries';
import type { Project, Task } from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';
import { ConfirmDialog } from '@/components/app/dialogs';
import { CopyField, Row, Section, SettingsPage, Switch } from '@/components/app/settings';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { GithubIcon, Skeleton } from '@/components/ui/atoms';

export default function ProjectSettings() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const { user } = useAuth();
  const { data: project } = useProject(workspaceId, projectId);
  const { canEdit, isAdmin } = useMyRole(workspaceId);
  useEffect(() => {
    if (project && window.location.hash) document.querySelector(window.location.hash)?.scrollIntoView();
  }, [project]);

  if (!project) return <Skeleton className="m-6 h-64" />;
  const canManage = isAdmin || project.ownerId === user?.id;

  return (
    <SettingsPage>
      <General workspaceId={workspaceId} project={project} canEdit={canEdit} />
      <Feedback workspaceId={workspaceId} projectId={projectId} canEdit={canEdit} />
      <Roadmap workspaceId={workspaceId} project={project} canManage={canManage && canEdit} />
      <GithubSection workspaceId={workspaceId} projectId={projectId} canManage={canManage && canEdit} />
      {canManage && canEdit && <Danger workspaceId={workspaceId} project={project} />}
    </SettingsPage>
  );
}

function useProjectWriter(workspaceId: string) {
  const qc = useQueryClient();
  return (project: Project) => {
    qc.setQueryData(qk.project(workspaceId, project.id), project);
    void qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
  };
}

function General({ workspaceId, project, canEdit }: { workspaceId: string; project: Project; canEdit: boolean }) {
  const write = useProjectWriter(workspaceId);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = name !== project.name || description !== (project.description ?? '');

  return (
    <Section title="General">
      <form
        className="space-y-4 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const res = await api<{ project: Project }>(projectPath(workspaceId, project.id), { method: 'PATCH', body: { name, description: description || null } });
            write(res.project);
            toast.success('Project updated');
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label="Name" htmlFor="pname">
            <Input id="pname" value={name} disabled={!canEdit} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Key" hint="Fixed once created">
            <Input value={project.key} disabled className="font-mono" />
          </Field>
        </div>
        <Field label="Description" htmlFor="pdesc">
          <Textarea id="pdesc" rows={3} value={description} disabled={!canEdit} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {canEdit && (
          <div className="flex justify-end">
            <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!dirty || !name.trim()}>
              Save changes
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

function Feedback({ workspaceId, projectId, canEdit }: { workspaceId: string; projectId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: items, isLoading } = useFeedback(workspaceId, projectId);
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (id: string, action: 'accept' | 'decline') => {
    setBusy(id);
    try {
      const res = await api<{ task?: Task }>(`${projectPath(workspaceId, projectId)}/feedback/${id}/${action}`, { method: 'POST' });
      qc.setQueryData(qk.feedback(projectId), (list: typeof items) => list?.filter((f) => f.id !== id));
      void qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
      if (res.task) toast.success(`Created ${res.task.key} on the roadmap`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section id="feedback" title="Feedback inbox" description="Suggestions people sent from your public roadmap. Accepting one creates a public task.">
      {isLoading ? (
        <Skeleton className="m-4 h-12" />
      ) : !items?.length ? (
        <p className="p-4 text-sm text-muted-foreground">No new feedback.</p>
      ) : (
        items.map((f) => (
          <Row
            key={f.id}
            title={f.title}
            description={
              <>
                {f.body && <span className="line-clamp-2">{f.body}</span>}
                <span className="text-xs">
                  {f.authorName ? `${f.authorName} · ` : ''}
                  {timeAgo(f.createdAt)}
                </span>
              </>
            }
          >
            {canEdit && (
              <>
                <Button size="sm" variant="ghost" disabled={busy === f.id} onClick={() => act(f.id, 'decline')}>
                  <X className="h-3.5 w-3.5" /> Decline
                </Button>
                <Button size="sm" loading={busy === f.id} onClick={() => act(f.id, 'accept')}>
                  <Check className="h-3.5 w-3.5" /> Accept
                </Button>
              </>
            )}
          </Row>
        ))
      )}
    </Section>
  );
}

function Roadmap({ workspaceId, project, canManage }: { workspaceId: string; project: Project; canManage: boolean }) {
  const write = useProjectWriter(workspaceId);
  const [slug, setSlug] = useState(project.publicSlug ?? '');
  const url = project.publicSlug && typeof window !== 'undefined' ? `${window.location.origin}/r/${project.publicSlug}` : '';

  const update = async (body: Record<string, unknown>) => {
    try {
      const res = await api<{ project: Project }>(`${projectPath(workspaceId, project.id)}/roadmap`, { method: 'PATCH', body });
      write(res.project);
      setSlug(res.project.publicSlug ?? '');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Section title="Public roadmap" description="A read-only page for your users. Only tasks you mark as public appear on it, without assignees.">
      <Row title="Publish roadmap" description={project.isPublic ? 'Anyone with the link can see it.' : 'Private to this workspace.'}>
        <Switch label="Publish roadmap" checked={project.isPublic} disabled={!canManage} onChange={(v) => update({ isPublic: v })} />
      </Row>
      {project.isPublic && (
        <>
          <Row title="Accept feedback" description="Show a suggestion form. Submissions land in the inbox above.">
            <Switch label="Accept feedback" checked={project.acceptFeedback} disabled={!canManage} onChange={(v) => update({ acceptFeedback: v })} />
          </Row>
          <div className="space-y-3 p-4">
            <Field label="Link">
              <div className="flex gap-2">
                <div className="flex-1">
                  <CopyField value={url} onCopy={() => toast.success('Link copied')} />
                </div>
                <Button size="sm" onClick={() => window.open(url, '_blank')}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </Button>
              </div>
            </Field>
            {canManage && (
              <form
                className="flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void update({ publicSlug: slug });
                }}
              >
                <Field
                  label="Custom address"
                  htmlFor="roadmap-slug"
                  className="flex-1"
                  hint="3–60 lowercase letters, numbers and single dashes."
                  error={slug && !SLUG_RE.test(slug) ? 'Use lowercase letters, numbers and single dashes (3–60).' : undefined}
                >
                  <Input id="roadmap-slug" value={slug} maxLength={60} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))} className="font-mono" />
                </Field>
                <Button type="submit" size="md" className="mb-[22px]" disabled={slug === project.publicSlug || !SLUG_RE.test(slug)}>
                  Save
                </Button>
              </form>
            )}
          </div>
        </>
      )}
    </Section>
  );
}

/** Same rules as the API (owner: letters, digits, dashes; repo may also use . and _). */
const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const SLUG_RE = /^(?=.{3,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

function GithubSection({ workspaceId, projectId, canManage }: { workspaceId: string; projectId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { data } = useGithub(workspaceId, projectId);
  const [repo, setRepo] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const integration = data?.integration;

  const connect = async (repoFullName: string) => {
    setBusy(true);
    try {
      const res = await api<{ integration: NonNullable<typeof integration>; secret: string; projectKey: string }>(`${projectPath(workspaceId, projectId)}/github`, {
        method: 'PUT',
        body: { repoFullName },
      });
      qc.setQueryData(qk.github(projectId), { integration: res.integration, projectKey: res.projectKey });
      void qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
      setSecret(res.secret);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="GitHub"
      description={
        <>
          Mention a task ID like <span className="font-mono text-foreground">{data?.projectKey ?? 'APP'}-12</span> in a pull request title, description or branch.
          Opening the PR moves the task to In review; merging it moves it to Done.
        </>
      }
    >
      {!integration ? (
        <form
          className="flex flex-col gap-2 p-4 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void connect(repo);
          }}
        >
          <Field
            label="Repository"
            htmlFor="gh-repo"
            className="flex-1"
            error={repo && repo.includes('/') && !REPO_RE.test(repo) ? 'Use owner/repository (owner: letters, numbers, dashes)' : undefined}
          >
            <Input id="gh-repo" value={repo} disabled={!canManage} placeholder="owner/repository" onChange={(e) => setRepo(e.target.value.trim())} />
          </Field>
          <Button type="submit" variant="primary" loading={busy} disabled={!canManage || !REPO_RE.test(repo)}>
            <GithubIcon className="h-3.5 w-3.5" /> Connect
          </Button>
        </form>
      ) : (
        <>
          <Row
            title={
              <span className="flex items-center gap-2">
                <GithubIcon /> {integration.repoFullName}
              </span>
            }
            description={integration.lastDeliveryAt ? `Last event ${timeAgo(integration.lastDeliveryAt)}` : 'Waiting for the first event from GitHub'}
          >
            {canManage && (
              <>
                <Button size="sm" variant="ghost" loading={busy} onClick={() => connect(integration.repoFullName)}>
                  New secret
                </Button>
                <Button size="sm" variant="danger-ghost" onClick={() => setConfirmRemove(true)}>
                  Disconnect
                </Button>
              </>
            )}
          </Row>
          <div className="space-y-3 border-b p-4 text-sm">
            <p className="font-medium">Webhook setup</p>
            <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
              <li>
                In GitHub, open{' '}
                <a className="text-foreground underline-offset-4 hover:underline" href={`https://github.com/${integration.repoFullName}/settings/hooks/new`} target="_blank" rel="noreferrer">
                  Settings → Webhooks → Add webhook
                </a>
                .
              </li>
              <li>
                Payload URL: <CopyField value={integration.webhookUrl} onCopy={() => toast.success('Copied')} />
              </li>
              <li>Content type: application/json. Events: “Pull requests”.</li>
              <li>
                Secret:{' '}
                {secret ? (
                  <>
                    <CopyField value={secret} onCopy={() => toast.success('Copied')} />
                    <span className="mt-1 flex items-center gap-1 text-xs text-warning">
                      <CircleAlert className="h-3 w-3" /> Shown once. It is stored encrypted and can&apos;t be displayed again.
                    </span>
                  </>
                ) : (
                  <span>hidden — choose “New secret” to generate one (this replaces the old one).</span>
                )}
              </li>
            </ol>
          </div>
          <div className="p-4">
            <p className="mb-2 text-sm font-medium">Recent deliveries</p>
            {integration.deliveries.length ? (
              <ul className="divide-y text-sm">
                {integration.deliveries.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 py-2">
                    <span className={cn('h-1.5 w-1.5 rounded-full', d.status === 'processed' ? 'bg-emerald-500' : d.status === 'ignored' ? 'bg-zinc-400' : 'bg-danger')} />
                    <span className="font-mono text-xs">
                      {d.event}
                      {d.action ? `.${d.action}` : ''}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.detail}</span>
                    <span className="shrink-0 text-2xs text-muted-foreground">{timeAgo(d.receivedAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">None yet. GitHub sends a “ping” right after you add the webhook.</p>
            )}
          </div>
        </>
      )}
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Disconnect GitHub?"
        description="Pull requests will stop updating tasks. Existing links on tasks stay."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          await api(`${projectPath(workspaceId, projectId)}/github`, { method: 'DELETE' });
          qc.setQueryData(qk.github(projectId), { integration: null, projectKey: data?.projectKey ?? '' });
          setSecret(null);
        }}
      />
    </Section>
  );
}

function Danger({ workspaceId, project }: { workspaceId: string; project: Project }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  return (
    <Section title="Danger zone" danger>
      <Row title="Delete this project" description="Removes the board, tasks and comments. The activity log keeps a record.">
        <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
          Delete project
        </Button>
      </Row>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${project.name}?`}
        description="This cannot be undone."
        requireText={project.key}
        confirmLabel="Delete project"
        onConfirm={async () => {
          await api(projectPath(workspaceId, project.id), { method: 'DELETE' });
          await qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
          router.replace(`/w/${workspaceId}`);
        }}
      />
    </Section>
  );
}
