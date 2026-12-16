'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/providers/auth';
import { useMyRole } from '@/lib/hooks';
import { useBoard, useWorkspace } from '@/lib/queries';
import type { TaskStatus } from '@/lib/types';
import { BoardView } from '@/components/board/board';
import { applyFilters, EMPTY_FILTERS, FilterBar, isFiltered, type Filters } from '@/components/board/filters';
import { ListView } from '@/components/board/list-view';
import { EmptyState, Skeleton } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api';

const VIEW_KEY = 'tf:view';

export default function BoardPage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const { user } = useAuth();
  const { canEdit } = useMyRole(workspaceId);
  const { data: workspace } = useWorkspace(workspaceId);
  const { data: board, isLoading, error, refetch, isFetching } = useBoard(workspaceId, projectId);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [view, setView] = useState<'board' | 'list'>('board');

  useEffect(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === 'list' || saved === 'board') setView(saved);
  }, []);

  const tasks = useMemo(() => (board ? applyFilters(board.tasks, filters, user?.id) : []), [board, filters, user?.id]);

  const open = (id: string) => {
    const params = new URLSearchParams(search.toString());
    params.set('task', id);
    router.replace(`${pathname}?${params}`, { scroll: false });
  };
  const add = (status: TaskStatus) => window.dispatchEvent(new CustomEvent('tf:new-task-in', { detail: status }));

  return (
    <div className="flex h-full flex-col">
      <FilterBar
        filters={filters}
        onChange={setFilters}
        members={workspace?.members ?? []}
        labels={workspace?.labels ?? []}
        view={view}
        onView={(v) => {
          setView(v);
          localStorage.setItem(VIEW_KEY, v);
        }}
      />
      <div className="min-h-0 flex-1">
        {error && !board ? (
          <EmptyState
            className="h-full"
            title="Couldn't load the board"
            description={errorMessage(error)}
            action={
              <Button loading={isFetching} onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        ) : isLoading || !board ? (
          <div className="flex gap-3 px-6 pt-10">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex-1 space-y-2">
                <Skeleton className="h-20" />
                <Skeleton className="h-16" />
              </div>
            ))}
          </div>
        ) : view === 'board' ? (
          <BoardView
            workspaceId={workspaceId}
            projectId={projectId}
            tasks={tasks}
            counts={board.counts}
            filtered={isFiltered(filters)}
            canEdit={canEdit}
            onOpen={open}
            onAdd={add}
          />
        ) : (
          <ListView tasks={tasks} counts={board.counts} filtered={isFiltered(filters)} onOpen={open} />
        )}
      </div>
    </div>
  );
}
