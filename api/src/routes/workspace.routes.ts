import { Router, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { requireWorkspaceRole } from '../middleware/workspace.middleware';
import { createWorkspaceSchema, inviteMemberSchema, updateWorkspaceSchema } from '../schemas/workspace.schema';
import projectRoutes from './project.routes';
import { joinUserToWorkspaceRoom } from '../socket/io';

const router: Router = Router();

// All workspace routes require basic authentication
router.use(authenticate);

// Scoped project (and nested task) routes
router.use('/:workspaceId/projects', projectRoutes);

// POST /workspaces - Create a workspace (creator automatically becomes ADMIN)
router.post('/', async (req: Request, res: Response) => {
  const parseResult = createWorkspaceSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({
      error: 'Validation error',
      details: parseResult.error.flatten().fieldErrors,
    });
  }

  const { name, slug } = parseResult.data;
  const userId = req.user!.id;

  try {
    const existing = await prisma.workspace.findUnique({
      where: { slug },
    });

    if (existing) {
      return res.status(409).json({ error: 'A workspace with this slug already exists' });
    }

    const workspace = await prisma.workspace.create({
      data: {
        name,
        slug,
        ownerId: userId,
        members: {
          create: {
            userId,
            role: Role.ADMIN,
          },
        },
      },
      include: {
        members: true,
      },
    });

    joinUserToWorkspaceRoom(userId, workspace.id);

    return res.status(201).json({ workspace });
  } catch (error) {
    console.error('Error creating workspace:', error);
    return res.status(500).json({ error: 'Internal server error creating workspace' });
  }
});

// GET /workspaces - List all workspaces where the user is a member
router.get('/', async (req: Request, res: Response) => {
  const userId = req.user!.id;

  try {
    const workspaces = await prisma.workspace.findMany({
      where: {
        members: {
          some: {
            userId,
          },
        },
      },
      include: {
        members: {
          where: {
            userId,
          },
          select: {
            role: true,
            joinedAt: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return res.json({ workspaces });
  } catch (error) {
    console.error('Error fetching workspaces:', error);
    return res.status(500).json({ error: 'Internal server error fetching workspaces' });
  }
});

// GET /workspaces/:workspaceId - Get workspace details (requires membership)
router.get(
  '/:workspaceId',
  requireWorkspaceRole([Role.ADMIN, Role.MEMBER, Role.VIEWER]),
  async (req: Request, res: Response) => {
    const { workspaceId } = req.params;

    try {
      const workspace = await prisma.workspace.findUnique({
        where: { id: workspaceId },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  avatarUrl: true,
                },
              },
            },
          },
        },
      });

      if (!workspace) {
        return res.status(404).json({ error: 'Workspace not found' });
      }

      return res.json({ workspace });
    } catch (error) {
      console.error('Error fetching workspace:', error);
      return res.status(500).json({ error: 'Internal server error fetching workspace' });
    }
  }
);

// PATCH /workspaces/:workspaceId - Update workspace name/slug (ADMIN only)
router.patch(
  '/:workspaceId',
  requireWorkspaceRole([Role.ADMIN]),
  async (req: Request, res: Response) => {
    const { workspaceId } = req.params;
    const parseResult = updateWorkspaceSchema.safeParse(req.body);

    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { name, slug } = parseResult.data;

    try {
      if (slug) {
        const conflict = await prisma.workspace.findFirst({
          where: {
            slug,
            NOT: { id: workspaceId! },
          },
          select: { id: true },
        });
        if (conflict) {
          return res.status(409).json({ error: 'A workspace with this slug already exists' });
        }
      }

      const workspace = await prisma.workspace.update({
        where: { id: workspaceId! },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(slug !== undefined ? { slug } : {}),
        },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  avatarUrl: true,
                },
              },
            },
          },
        },
      });

      return res.json({ workspace });
    } catch (error) {
      console.error('Error updating workspace:', error);
      return res.status(500).json({ error: 'Internal server error updating workspace' });
    }
  }
);

// POST /workspaces/:workspaceId/invite - Invite/add member (only ADMIN role allowed)
router.post(
  '/:workspaceId/invite',
  requireWorkspaceRole([Role.ADMIN]),
  async (req: Request, res: Response) => {
    const { workspaceId } = req.params;
    const parseResult = inviteMemberSchema.safeParse(req.body);

    if (!parseResult.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { email, role } = parseResult.data;

    try {
      const targetUser = await prisma.user.findUnique({
        where: { email },
      });

      if (!targetUser) {
        return res.status(404).json({ error: 'User with this email not found' });
      }

      const existingMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: workspaceId!,
            userId: targetUser.id,
          },
        },
      });

      if (existingMember) {
        return res.status(409).json({ error: 'User is already a member of this workspace' });
      }

      const membership = await prisma.workspaceMember.create({
        data: {
          workspaceId: workspaceId!,
          userId: targetUser.id,
          role,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              avatarUrl: true,
            },
          },
        },
      });

      joinUserToWorkspaceRoom(targetUser.id, workspaceId!);

      return res.status(201).json({ membership });
    } catch (error) {
      console.error('Error inviting member:', error);
      return res.status(500).json({ error: 'Internal server error inviting member' });
    }
  }
);

export default router;
