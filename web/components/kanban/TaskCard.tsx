'use client';

import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, GripVertical, User as UserIcon } from 'lucide-react';
import { Task } from '@/types';
import { PRIORITY_CONFIG } from './constants';

interface TaskCardContentProps {
  task: Task;
  isOverlay?: boolean;
}

export function TaskCardContent({ task, isOverlay = false }: TaskCardContentProps) {
  const priorityStyle = PRIORITY_CONFIG[task.priority];

  const formattedDue = task.dueDate
    ? new Date(task.dueDate).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })
    : null;

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white p-3.5 transition ${
        isOverlay
          ? 'rotate-1 shadow-xl ring-2 ring-brand-500/30'
          : 'shadow-sm hover:border-brand-300 hover:shadow-md'
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${priorityStyle.badgeClass}`}
        >
          {priorityStyle.label}
        </span>
        <GripVertical className="h-4 w-4 text-slate-300" />
      </div>

      <h4 className="text-sm font-semibold text-slate-900 line-clamp-2">{task.title}</h4>

      {task.description && (
        <p className="mt-1.5 text-xs text-slate-500 line-clamp-2">{task.description}</p>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
        {task.assignee ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
              {task.assignee.name.charAt(0).toUpperCase()}
            </span>
            <span className="truncate font-medium text-slate-700">{task.assignee.name}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 text-slate-400">
            <UserIcon className="h-3.5 w-3.5" />
            <span>Unassigned</span>
          </div>
        )}

        {formattedDue && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
            <Calendar className="h-3 w-3" />
            {formattedDue}
          </span>
        )}
      </div>
    </div>
  );
}

interface TaskCardProps {
  task: Task;
  onSelect: (task: Task) => void;
}

export function TaskCard({ task, onSelect }: TaskCardProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={() => onSelect(task)}
      className={`cursor-grab touch-none active:cursor-grabbing ${
        isDragging ? 'opacity-35' : 'opacity-100'
      }`}
    >
      <TaskCardContent task={task} />
    </div>
  );
}
