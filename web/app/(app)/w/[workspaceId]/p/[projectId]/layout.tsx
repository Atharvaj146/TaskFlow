'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ExternalLink, Plus } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { intents, useHotkey, useMyRole } from '@/lib/hooks';
import { useProject } from '@/lib/queries';
import type { TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/app/page-header';
import { CreateTaskDialog } from '@/components/board/create-task';
import { TaskSheet } from '@/components/board/task-sheet';
import { Button } from '@/components/ui/button';
import { EmptyState, Kbd } from '@/components/ui/atoms';
import { Tooltip } from '@/components/ui/menu';

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const { data: project, error } = useProject(workspaceId, projectId);
  const { canEdit } = useMyRole(workspaceId);
  const [creating, setCreating] = useState<TaskStatus | null>(null);

  const base = `/w/${workspaceId}/p/${projectId}`;
  const taskId = search.get('task');

  const openNew = useCallback(() => canEdit && setCreating('TODO'), [canEdit]);
  useHotkey('c', openNew, { enabled: canEdit });
  useEffect(() => intents.onNewTask(openNew), [openNew]);
  useEffect(() => {
    const onAdd = (e: Event) => setCreating((e as CustomEvent<TaskStatus>).detail);
    window.addEventListener('tf:new-task-in', onAdd);
    return () => window.removeEventListener('tf:new-task-in', onAdd);
  }, []);

  const closeTask = () => {
    const params = new URLSearchParams(search.toString());
    params.delete('task');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
    return (
      <EmptyState
        className="flex-1"
        title="Project not found"
        description="It may have been deleted, or the link is wrong."
        action={
          <Button variant="primary" onClick={() => router.replace(`/w/${workspaceId}`)}>
            Back to overview
          </Button>
        }
      />
    );
  }

  const tabs = [
    { href: base, label: 'Board' },
    { href: `${base}/timeline`, label: 'Time travel' },
    { href: `${base}/insights`, label: 'Insights' },
    { href: `${base}/settings`, label: 'Settings' },
  ];

  return (
    <>
      <PageHeader>
        <span className="hidden font-mono text-xs text-muted-foreground sm:inline">{project?.key}</span>
        <h1 className="truncate text-sm font-semibold">{project?.name ?? ''}</h1>
        <nav className="no-scrollbar ml-2 flex h-full items-stretch gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const active = t.href === base ? pathname === base : pathname.startsWith(t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                className={cn(
                  'flex items-center whitespace-nowrap border-b-2 px-2 text-sm transition-colors',
                  active ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        <span className="flex-1" />
        {project?.isPublic && project.publicSlug && (
          <Button size="sm" variant="ghost" className="hidden lg:inline-flex" onClick={() => window.open(`/r/${project.publicSlug}`, '_blank')}>
            Roadmap <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        )}
        {canEdit && (
          <Tooltip
            content={
              <span className="flex items-center gap-1.5">
                New task <Kbd className="border-0 bg-white/20 text-current">C</Kbd>
              </span>
            }
          >
            <Button size="sm" variant="primary" onClick={() => setCreating('TODO')}>
              <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">New task</span>
            </Button>
          </Tooltip>
        )}
      </PageHeader>

      <main className="min-h-0 flex-1">{children}</main>

      {project && (
        <>
          <CreateTaskDialog
            workspaceId={workspaceId}
            projectId={projectId}
            projectKey={project.key}
            roadmapEnabled={project.isPublic}
            open={creating !== null}
            initialStatus={creating ?? 'TODO'}
            onOpenChange={(o) => !o && setCreating(null)}
          />
          <TaskSheet workspaceId={workspaceId} projectId={projectId} taskId={taskId} roadmapEnabled={project.isPublic} onClose={closeTask} />
        </>
      )}
    </>
  );
}
