'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ROLE_LABEL } from '@/lib/constants';
import { useParams } from 'next/navigation';
import { FolderKanban, Globe, GitBranch, Plus, UserPlus } from 'lucide-react';
import { useAuth } from '@/components/providers/auth';
import { useMyRole } from '@/lib/hooks';
import { useProjects, useWorkspace, useWorkspaceActivity } from '@/lib/queries';
import type { Activity, Project } from '@/lib/types';
import { plural, timeAgo } from '@/lib/utils';
import { PageHeader } from '@/components/app/page-header';
import { CreateProjectDialog } from '@/components/app/dialogs';
import { describeActivity } from '@/components/board/task-sheet';
import { Avatar, EmptyState, Skeleton } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';

function ProjectCard({ project, workspaceId }: { project: Project; workspaceId: string }) {
  return (
    <Link
      href={`/w/${workspaceId}/p/${project.id}`}
      className="group flex flex-col rounded-lg border bg-card p-4 shadow-card transition-colors hover:border-foreground/20"
    >
      <div className="flex items-center gap-2">
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">{project.key}</span>
        <span className="flex-1" />
        {project.github && <GitBranch className="h-3.5 w-3.5 text-muted-foreground" aria-label={`Linked to ${project.github.repoFullName}`} />}
        {project.isPublic && <Globe className="h-3.5 w-3.5 text-muted-foreground" aria-label="Public roadmap" />}
      </div>
      <h3 className="mt-3 text-sm font-medium">{project.name}</h3>
      <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm text-muted-foreground">{project.description || 'No description'}</p>
      <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Avatar user={project.owner} size={16} />
        <span>{plural(project._count.tasks, 'task')}</span>
        {project._count.feedback > 0 && <span className="text-accent">· {project._count.feedback} new feedback</span>}
      </div>
    </Link>
  );
}

function feedSentence(a: Activity, members: Parameters<typeof describeActivity>[1], projects: Project[]) {
  const m = (a.metadata ?? {}) as Record<string, unknown>;
  const project = projects.find((p) => p.id === a.projectId);
  const key = a.taskKey ?? null;
  if (a.action.startsWith('task.') && a.action !== 'task.github_linked') {
    return (
      <>
        {describeActivity(a, members)}
        {key && <span className="ml-1 font-mono text-xs">{key}</span>}
      </>
    );
  }
  switch (a.action) {
    case 'project.created':
      return <>created project {String(m['name'] ?? '')}</>;
    case 'project.updated':
      return <>updated project {project?.name ?? ''}</>;
    case 'project.deleted':
      return <>deleted project {String(m['name'] ?? '')}</>;
    case 'member.joined':
      return <>joined the workspace</>;
    case 'member.left':
      return <>left the workspace</>;
    case 'member.added':
      return <>added {String(m['name'] ?? 'a member')}</>;
    case 'member.removed':
      return <>removed {String(m['name'] ?? 'a member')}</>;
    case 'member.role_changed':
      return (
        <>
          made {String(m['name'] ?? 'a member')} {String(m['to'] ?? '').toLowerCase()}
        </>
      );
    case 'comment.created':
      return <>commented{key && <span className="ml-1 font-mono text-xs">on {key}</span>}</>;
    case 'workspace.ownership_transferred':
      return <>transferred workspace ownership</>;
    default:
      return <>{a.action.replace('.', ' ').replace(/_/g, ' ')}</>;
  }
}

export default function WorkspaceOverview() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const { user } = useAuth();
  const { data: workspace } = useWorkspace(workspaceId);
  const { data: projects, isLoading } = useProjects(workspaceId);
  const { data: activity } = useWorkspaceActivity(workspaceId);
  const { canEdit, isAdmin } = useMyRole(workspaceId);
  const [creating, setCreating] = useState(false);
  const members = workspace?.members ?? [];

  return (
    <>
      <PageHeader>
        <h1 className="text-sm font-semibold">Overview</h1>
      </PageHeader>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-4 py-8 md:px-6">
          <h2 className="text-xl font-semibold tracking-tight">Good to see you, {user?.name.split(' ')[0]}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {workspace ? `${workspace.name} · ${members.length} member${members.length === 1 ? '' : 's'} · ${projects?.length ?? 0} project${projects?.length === 1 ? '' : 's'}` : ' '}
          </p>

          <section className="mt-8">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-medium">Projects</h3>
              {canEdit && (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus className="h-3.5 w-3.5" /> New project
                </Button>
              )}
            </div>
            {isLoading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Skeleton className="h-36" />
                <Skeleton className="h-36" />
              </div>
            ) : projects?.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {projects.map((p) => (
                  <ProjectCard key={p.id} project={p} workspaceId={workspaceId} />
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed">
                <EmptyState
                  icon={<FolderKanban className="h-8 w-8" />}
                  title="No projects yet"
                  description="Projects hold a board, its history and its analytics."
                  action={
                    canEdit && (
                      <Button variant="primary" onClick={() => setCreating(true)}>
                        Create a project
                      </Button>
                    )
                  }
                />
              </div>
            )}
          </section>

          <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_260px]">
            <section>
              <h3 className="mb-3 text-sm font-medium">Recent activity</h3>
              {activity?.length ? (
                <ol className="divide-y rounded-lg border bg-card">
                  {activity.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <Avatar user={a.user} size={20} />
                      <p className="min-w-0 flex-1 truncate text-muted-foreground">
                        <span className="font-medium text-foreground">{a.user?.name ?? 'GitHub'}</span> {feedSentence(a, members, projects ?? [])}
                      </p>
                      <time className="shrink-0 text-2xs text-muted-foreground">{timeAgo(a.createdAt)}</time>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nothing has happened yet.</p>
              )}
            </section>

            <section>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-medium">Members</h3>
                {isAdmin && (
                  <Link href={`/w/${workspaceId}/settings#members`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                    <UserPlus className="h-3.5 w-3.5" /> Invite
                  </Link>
                )}
              </div>
              <ul className="space-y-2">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center gap-2.5 text-sm">
                    <Avatar user={m.user} size={22} />
                    <span className="flex-1 truncate">{m.user.name}</span>
                    <span className="text-2xs text-muted-foreground">
                      {m.userId === workspace?.ownerId ? 'Owner' : ROLE_LABEL[m.role]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
      <CreateProjectDialog workspaceId={workspaceId} open={creating} onOpenChange={setCreating} />
    </>
  );
}
