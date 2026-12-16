'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import * as D from '@radix-ui/react-dialog';
import { useTheme } from 'next-themes';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, FolderKanban, History, Home, Monitor, Moon, Plus, Settings, Sun, UserCog } from 'lucide-react';
import { api } from '@/lib/api';
import { useDebounced, useHotkey, intents } from '@/lib/hooks';
import { useProjects } from '@/lib/queries';
import type { Task } from '@/lib/types';
import { StatusIcon } from '@/components/ui/atoms';

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const router = useRouter();
  const { setTheme } = useTheme();
  const params = useParams<{ workspaceId?: string; projectId?: string }>();
  const { workspaceId, projectId } = params;
  const { data: projects } = useProjects(workspaceId);
  const term = useDebounced(search.trim(), 200);

  useHotkey('k', useCallback(() => setOpen((o) => !o), []), { meta: true });
  useEffect(() => {
    const open = () => setOpen(true);
    window.addEventListener('tf:command', open);
    return () => window.removeEventListener('tf:command', open);
  }, []);

  const { data: tasks } = useQuery({
    queryKey: ['palette-search', projectId, term],
    queryFn: () =>
      api<{ tasks: Task[] }>(`/workspaces/${workspaceId}/projects/${projectId}/tasks?search=${encodeURIComponent(term)}&limit=8`).then(
        (r) => r.tasks
      ),
    enabled: open && Boolean(workspaceId && projectId) && term.length >= 2,
    staleTime: 10_000,
  });

  const go = (path: string) => {
    setOpen(false);
    setSearch('');
    router.push(path);
  };
  const run = (fn: () => void) => {
    setOpen(false);
    setSearch('');
    fn();
  };

  const item = 'flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm aria-selected:bg-muted';
  const group = 'px-1 pb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground';
  const icon = 'h-4 w-4 text-muted-foreground';

  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/30 data-[state=open]:animate-fade-in" />
        <D.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[14vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border bg-card shadow-pop data-[state=open]:animate-scale-in"
        >
          <D.Title className="sr-only">Command menu</D.Title>
          <Command loop filter={paletteFilter}>
            <Command.Input
              value={search}
              onValueChange={setSearch}
              placeholder={projectId ? 'Search tasks, jump to a project, run a command…' : 'Jump to a project or run a command…'}
              className="h-12 w-full border-b bg-transparent px-4 text-base outline-none placeholder:text-muted-foreground"
            />
            <Command.List className="scrollbar-thin max-h-[380px] overflow-y-auto py-2">
              <Command.Empty className="py-10 text-center text-sm text-muted-foreground">No results.</Command.Empty>

              {tasks && tasks.length > 0 && (
                <Command.Group heading="Tasks" className={group}>
                  {tasks.map((t) => (
                    <Command.Item key={t.id} value={`task ${t.id} ${t.key} ${t.title}`} className={item} onSelect={() => go(`/w/${workspaceId}/p/${t.projectId}?task=${t.id}`)}>
                      <StatusIcon status={t.status} />
                      <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{t.key}</span>
                      <span className="truncate">{t.title}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {workspaceId && (
                <Command.Group heading="Actions" className={group}>
                  {projectId && (
                    <Command.Item className={item} onSelect={() => run(intents.newTask)}>
                      <Plus className={icon} /> New task
                    </Command.Item>
                  )}
                  <Command.Item className={item} onSelect={() => go(`/w/${workspaceId}`)}>
                    <Home className={icon} /> Go to overview
                  </Command.Item>
                  {projectId && (
                    <>
                      <Command.Item className={item} onSelect={() => go(`/w/${workspaceId}/p/${projectId}/timeline`)}>
                        <History className={icon} /> Open time travel
                      </Command.Item>
                      <Command.Item className={item} onSelect={() => go(`/w/${workspaceId}/p/${projectId}/insights`)}>
                        <BarChart3 className={icon} /> Open insights
                      </Command.Item>
                    </>
                  )}
                  <Command.Item className={item} onSelect={() => go(`/w/${workspaceId}/settings`)}>
                    <Settings className={icon} /> Workspace settings
                  </Command.Item>
                  <Command.Item className={item} onSelect={() => go('/settings')}>
                    <UserCog className={icon} /> Account settings
                  </Command.Item>
                </Command.Group>
              )}

              {projects && projects.length > 0 && (
                <Command.Group heading="Projects" className={group}>
                  {projects.map((p) => (
                    <Command.Item key={p.id} value={`project ${p.name} ${p.key}`} className={item} onSelect={() => go(`/w/${workspaceId}/p/${p.id}`)}>
                      <FolderKanban className={icon} />
                      <span className="truncate">{p.name}</span>
                      <span className="ml-auto font-mono text-2xs text-muted-foreground">{p.key}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              <Command.Group heading="Theme" className={group}>
                <Command.Item className={item} onSelect={() => run(() => setTheme('light'))}>
                  <Sun className={icon} /> Light theme
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => setTheme('dark'))}>
                  <Moon className={icon} /> Dark theme
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => setTheme('system'))}>
                  <Monitor className={icon} /> System theme
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export const openCommandPalette = () => window.dispatchEvent(new CustomEvent('tf:command'));

/**
 * Tasks are already searched on the server, so they always stay; everything
 * else (actions, projects, themes) must contain every word typed.
 */
function paletteFilter(value: string, search: string) {
  if (value.startsWith('task ')) return 1;
  const haystack = value.toLowerCase();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => haystack.includes(w)) ? 1 : 0;
}
