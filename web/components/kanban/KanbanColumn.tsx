'use client';

import React from 'react';
import { useDroppable } from '@dnd-kit/core';
import { Plus } from 'lucide-react';
import { Task, TaskStatus } from '@/types';
import { KanbanColumnMeta } from './constants';
import { TaskCard } from './TaskCard';

interface KanbanColumnProps {
  column: KanbanColumnMeta;
  tasks: Task[];
  canCreate: boolean;
  onAddTask: (status: TaskStatus) => void;
  onSelectTask: (task: Task) => void;
}

export function KanbanColumn({
  column,
  tasks,
  canCreate,
  onAddTask,
  onSelectTask,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: column.status,
  });

  return (
    <section
      ref={setNodeRef}
      className={`flex min-h-[420px] min-w-[280px] flex-1 flex-col rounded-2xl border border-t-4 bg-slate-100/80 transition-colors ${
        column.accentBorder
      } ${
        isOver
          ? 'border-brand-400 bg-brand-50/50 ring-2 ring-brand-500/20'
          : 'border-slate-200'
      }`}
    >
      {/* Column Header */}
      <div className="flex items-center justify-between px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${column.dotColor}`} />
          <h3 className="text-sm font-semibold text-slate-800">{column.label}</h3>
          <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 shadow-sm">
            {tasks.length}
          </span>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => onAddTask(column.status)}
            className="rounded-lg p-1 text-slate-500 transition hover:bg-white hover:text-slate-900 hover:shadow-sm"
            title={`Add task to ${column.label}`}
            aria-label={`Add task to ${column.label}`}
          >
            <Plus className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Cards Container */}
      <div className="flex-1 space-y-2.5 px-3 pb-3">
        {tasks.length === 0 ? (
          <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-300/80 text-xs text-slate-400">
            Drop tasks here
          </div>
        ) : (
          tasks.map((task) => (
            <TaskCard key={task.id} task={task} onSelect={onSelectTask} />
          ))
        )}
      </div>
    </section>
  );
}
