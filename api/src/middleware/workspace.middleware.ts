import { Request, Response, NextFunction } from 'express';
import { Role, WorkspaceMember } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError, unauthorized } from '../lib/errors';
import { param } from '../lib/params';

export const ALL_ROLES: Role[] = [Role.ADMIN, Role.MEMBER, Role.VIEWER];
export const EDITOR_ROLES: Role[] = [Role.ADMIN, Role.MEMBER];
export const ADMIN_ONLY: Role[] = [Role.ADMIN];

/**
 * Workspace isolation + RBAC in one place:
 *  1. the caller must be a member of `:workspaceId` (else 403), and
 *  2. their role must be in `allowedRoles` (else 403).
 * The membership is attached to `req.workspaceMember` for later checks.
 */
export function requireWorkspaceRole(allowedRoles: Role[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const workspaceId = param(req, 'workspaceId');
    const userId = req.user?.id;
    if (!userId) return next(unauthorized());
    if (!workspaceId) return next(new AppError(400, 'Workspace ID required'));

    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });

    if (!member) return next(new AppError(403, 'Access denied: not a member of this workspace'));
    if (!allowedRoles.includes(member.role)) return next(new AppError(403, 'Access denied: insufficient permissions'));

    req.workspaceMember = member;
    return next();
  };
}

export function isAdmin(member: WorkspaceMember | undefined): boolean {
  return member?.role === Role.ADMIN;
}
