'use client';

import React, { useMemo, useState } from 'react';
import {
  closestCorners,
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Task, TaskStatus } from '@/types';
import { KANBAN_COLUMNS } from './constants';
import { KanbanColumn } from './KanbanColumn';
import { TaskCardContent } from './TaskCard';

interface KanbanBoardProps {
  tasks: Task[];
  canCreate: boolean;
  onMoveTask: (taskId: string, newStatus: TaskStatus) => Promise<void>;
  onAddTask: (status: TaskStatus) => void;
  onSelectTask: (task: Task) => void;
}

const VALID_STATUSES = new Set<TaskStatus>(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);

export function KanbanBoard({
  tasks,
  canCreate,
  onMoveTask,
  onAddTask,
  onSelectTask,
}: KanbanBoardProps) {
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      // Require 6px movement before starting drag so normal card clicks open the drawer
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor)
  );

  const groupedTasks = useMemo(() => {
    const map: Record<TaskStatus, Task[]> = {
      TODO: [],
      IN_PROGRESS: [],
      IN_REVIEW: [],
      DONE: [],
    };
    for (const task of tasks) {
      map[task.status].push(task);
    }
    return map;
  }, [tasks]);

  function handleDragStart(event: DragStartEvent) {
    const task = tasks.find((t) => t.id === String(event.active.id)) ?? null;
    setActiveTask(task);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveTask(null);
    const { active, over } = event;
    if (!over) return;

    const draggedId = String(active.id);
    const draggedTask = tasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;

    const overId = String(over.id);
    let targetStatus: TaskStatus | null = null;

    if (VALID_STATUSES.has(overId as TaskStatus)) {
      targetStatus = overId as TaskStatus;
    } else {
      const targetTask = tasks.find((t) => t.id === overId);
      if (targetTask) {
        targetStatus = targetTask.status;
      }
    }

    if (targetStatus && targetStatus !== draggedTask.status) {
      void onMoveTask(draggedTask.id, targetStatus);
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex gap-4 overflow-x-auto pb-4">
        {KANBAN_COLUMNS.map((col) => (
          <KanbanColumn
            key={col.status}
            column={col}
            tasks={groupedTasks[col.status]}
            canCreate={canCreate}
            onAddTask={onAddTask}
            onSelectTask={onSelectTask}
          />
        ))}
      </div>

      <DragOverlay>
        {activeTask ? <TaskCardContent task={activeTask} isOverlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}
