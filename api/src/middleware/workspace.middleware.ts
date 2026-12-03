import { Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';

export function requireWorkspaceRole(allowedRoles: Role[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const { workspaceId } = req.params;
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required' });
    }

    try {
      const member = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId,
          },
        },
      });

      // 1. Isolation check: Not a member of this workspace
      if (!member) {
        return res.status(403).json({ error: 'Access denied: not a member of this workspace' });
      }

      // 2. Role check: Role not permitted for this action
      if (!allowedRoles.includes(member.role)) {
        return res.status(403).json({ error: 'Access denied: insufficient permissions' });
      }

      req.workspaceMember = member;
      return next();
    } catch (error) {
      console.error('Error verifying workspace role:', error);
      return res.status(500).json({ error: 'Internal server error verifying workspace access' });
    }
  };
}
