import { Router, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { requireWorkspaceRole } from '../middleware/workspace.middleware';
import { createProjectSchema, updateProjectSchema } from '../schemas/project.schema';
import taskRoutes from './task.routes';

const router: Router = Router({ mergeParams: true });

const PROJECT_INCLUDE = {
  owner: {
    select: {
      id: true,
      name: true,
      email: true,
      avatarUrl: true,
    },
  },
  _count: {
    select: {
      tasks: true,
    },
  },
} as const;

// Mount task routes under /workspaces/:workspaceId/projects/:projectId/tasks
router.use('/:projectId/tasks', taskRoutes);

// POST /workspaces/:workspaceId/projects
router.post(
  '/',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER]),
  async (req: Request, res: Response) => {
    const parseResult = createProjectSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { workspaceId } = req.params;
    const userId = req.user!.id;
    const { name, description } = parseResult.data;

    try {
      const project = await prisma.project.create({
        data: {
          name,
          description: description ?? null,
          workspaceId: workspaceId!,
          ownerId: userId,
        },
        include: PROJECT_INCLUDE,
      });

      return res.status(201).json({ project });
    } catch (error) {
      console.error('Error creating project:', error);
      return res.status(500).json({ error: 'Internal server error creating project' });
    }
  }
);

// GET /workspaces/:workspaceId/projects
router.get(
  '/',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER, Role.VIEWER]),
  async (req: Request, res: Response) => {
    const { workspaceId } = req.params;

    try {
      const projects = await prisma.project.findMany({
        where: { workspaceId: workspaceId! },
        include: PROJECT_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });

      return res.json({ projects });
    } catch (error) {
      console.error('Error fetching projects:', error);
      return res.status(500).json({ error: 'Internal server error fetching projects' });
    }
  }
);

// GET /workspaces/:workspaceId/projects/:projectId
router.get(
  '/:projectId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER, Role.VIEWER]),
  async (req: Request, res: Response) => {
    const { workspaceId, projectId } = req.params;

    try {
      const project = await prisma.project.findFirst({
        where: {
          id: projectId!,
          workspaceId: workspaceId!,
        },
        include: PROJECT_INCLUDE,
      });

      if (!project) {
        return res.status(404).json({ error: 'Project not found in this workspace' });
      }

      return res.json({ project });
    } catch (error) {
      console.error('Error fetching project:', error);
      return res.status(500).json({ error: 'Internal server error fetching project' });
    }
  }
);

// PATCH /workspaces/:workspaceId/projects/:projectId
router.patch(
  '/:projectId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER]),
  async (req: Request, res: Response) => {
    const parseResult = updateProjectSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { workspaceId, projectId } = req.params;

    try {
      const existing = await prisma.project.findFirst({
        where: {
          id: projectId!,
          workspaceId: workspaceId!,
        },
      });

      if (!existing) {
        return res.status(404).json({ error: 'Project not found in this workspace' });
      }

      const project = await prisma.project.update({
        where: { id: existing.id },
        data: parseResult.data,
        include: PROJECT_INCLUDE,
      });

      return res.json({ project });
    } catch (error) {
      console.error('Error updating project:', error);
      return res.status(500).json({ error: 'Internal server error updating project' });
    }
  }
);

// DELETE /workspaces/:workspaceId/projects/:projectId
router.delete(
  '/:projectId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER]),
  async (req: Request, res: Response) => {
    const { workspaceId, projectId } = req.params;

    try {
      const existing = await prisma.project.findFirst({
        where: {
          id: projectId!,
          workspaceId: workspaceId!,
        },
      });

      if (!existing) {
        return res.status(404).json({ error: 'Project not found in this workspace' });
      }

      await prisma.project.delete({
        where: { id: existing.id },
      });

      return res.json({ message: 'Project deleted successfully' });
    } catch (error) {
      console.error('Error deleting project:', error);
      return res.status(500).json({ error: 'Internal server error deleting project' });
    }
  }
);

export default router;
