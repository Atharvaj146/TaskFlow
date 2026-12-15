import { z } from 'zod';
import { Priority, TaskStatus } from '@prisma/client';

const dateInputSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Invalid date format' })
  .transform((val) => new Date(val));

const id = z.string().trim().min(1).max(64);

export const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required').max(200),
  description: z.string().trim().max(10000).nullable().optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(Priority).optional(),
  assigneeId: id.nullable().optional(),
  dueDate: dateInputSchema.nullable().optional(),
  labelIds: z.array(id).max(10).optional(),
  isPublic: z.boolean().optional(),
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1, 'Task title cannot be empty').max(200).optional(),
    description: z.string().trim().max(10000).nullable().optional(),
    status: z.nativeEnum(TaskStatus).optional(),
    priority: z.nativeEnum(Priority).optional(),
    assigneeId: id.nullable().optional(),
    dueDate: dateInputSchema.nullable().optional(),
    labelIds: z.array(id).max(10).optional(),
    isPublic: z.boolean().optional(),
    /** Optimistic concurrency: if sent and stale, the server answers 409 */
    version: z.number().int().positive().optional(),
  })
  .refine((data) => Object.keys(data).filter((k) => k !== 'version').length > 0, {
    message: 'At least one field must be provided for update',
  });

/** Drag & drop: drop the task between `afterId` (above) and `beforeId` (below). */
export const moveTaskSchema = z.object({
  status: z.nativeEnum(TaskStatus),
  afterId: id.nullable().optional(),
  beforeId: id.nullable().optional(),
  version: z.number().int().positive().optional(),
});

export const taskQuerySchema = z.object({
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(Priority).optional(),
  assigneeId: z.string().trim().min(1).optional(),
  labelId: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  q: z.string().trim().min(1).max(200).optional(),
  cursor: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const boardQuerySchema = z.object({
  priority: z.nativeEnum(Priority).optional(),
  assigneeId: z.string().trim().min(1).optional(),
  labelId: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  /** How many completed tasks to include (most recent first) */
  doneLimit: z.coerce.number().int().min(0).max(500).default(30),
});

export const commentSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty').max(5000),
  mentionIds: z.array(id).max(20).optional(),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;
export type TaskQueryInput = z.infer<typeof taskQuerySchema>;
export type BoardQueryInput = z.infer<typeof boardQuerySchema>;
