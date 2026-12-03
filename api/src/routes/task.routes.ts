import { Router, Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { requireWorkspaceRole } from '../middleware/workspace.middleware';
import { createTaskSchema, taskQuerySchema, updateTaskSchema } from '../schemas/task.schema';
import {
  createTask,
  deleteTask,
  getTaskById,
  listTasks,
  ServiceError,
  updateTask,
} from '../services/task.service';

const router: Router = Router({ mergeParams: true });

/**
 * Ensures the target project exists and belongs to the authorized workspace.
 */
async function requireProjectInWorkspace(req: Request, res: Response, next: NextFunction) {
  const { workspaceId, projectId } = req.params;

  if (!workspaceId || !projectId) {
    return res.status(400).json({ error: 'Workspace ID and Project ID are required' });
  }

  try {
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        workspaceId,
      },
      select: { id: true },
    });

    if (!project) {
      return res.status(404).json({ error: 'Project not found in this workspace' });
    }

    return next();
  } catch (error) {
    console.error('Error verifying project scope:', error);
    return res.status(500).json({ error: 'Internal server error verifying project' });
  }
}

// POST /workspaces/:workspaceId/projects/:projectId/tasks
router.post(
  '/',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER]),
  requireProjectInWorkspace,
  async (req: Request, res: Response) => {
    const parseResult = createTaskSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    try {
      const task = await createTask({
        workspaceId: req.params['workspaceId']!,
        projectId: req.params['projectId']!,
        userId: req.user!.id,
        input: parseResult.data,
      });
      return res.status(201).json({ task });
    } catch (error) {
      if (error instanceof ServiceError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Error creating task:', error);
      return res.status(500).json({ error: 'Internal server error creating task' });
    }
  }
);

// GET /workspaces/:workspaceId/projects/:projectId/tasks
router.get(
  '/',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER, Role.VIEWER]),
  requireProjectInWorkspace,
  async (req: Request, res: Response) => {
    const parseResult = taskQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    try {
      const result = await listTasks({
        workspaceId: req.params['workspaceId']!,
        projectId: req.params['projectId']!,
        query: parseResult.data,
      });
      return res.json(result);
    } catch (error) {
      console.error('Error fetching tasks:', error);
      return res.status(500).json({ error: 'Internal server error fetching tasks' });
    }
  }
);

// GET /workspaces/:workspaceId/projects/:projectId/tasks/:taskId
router.get(
  '/:taskId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER, Role.VIEWER]),
  requireProjectInWorkspace,
  async (req: Request, res: Response) => {
    try {
      const task = await getTaskById({
        workspaceId: req.params['workspaceId']!,
        projectId: req.params['projectId']!,
        taskId: req.params['taskId']!,
      });
      return res.json({ task });
    } catch (error) {
      if (error instanceof ServiceError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Error fetching task:', error);
      return res.status(500).json({ error: 'Internal server error fetching task' });
    }
  }
);

// PATCH /workspaces/:workspaceId/projects/:projectId/tasks/:taskId
router.patch(
  '/:taskId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER]),
  requireProjectInWorkspace,
  async (req: Request, res: Response) => {
    const parseResult = updateTaskSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    try {
      const task = await updateTask({
        workspaceId: req.params['workspaceId']!,
        projectId: req.params['projectId']!,
        taskId: req.params['taskId']!,
        userId: req.user!.id,
        input: parseResult.data,
      });
      return res.json({ task });
    } catch (error) {
      if (error instanceof ServiceError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Error updating task:', error);
      return res.status(500).json({ error: 'Internal server error updating task' });
    }
  }
);

// DELETE /workspaces/:workspaceId/projects/:projectId/tasks/:taskId
router.delete(
  '/:taskId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER]),
  requireProjectInWorkspace,
  async (req: Request, res: Response) => {
    try {
      await deleteTask({
        workspaceId: req.params['workspaceId']!,
        projectId: req.params['projectId']!,
        taskId: req.params['taskId']!,
        userId: req.user!.id,
      });
      return res.json({ message: 'Task deleted successfully' });
    } catch (error) {
      if (error instanceof ServiceError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Error deleting task:', error);
      return res.status(500).json({ error: 'Internal server error deleting task' });
    }
  }
);

export default router;
