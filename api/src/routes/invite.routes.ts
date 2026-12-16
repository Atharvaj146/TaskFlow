import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { sha256 } from '../lib/crypto';
import { AppError, conflict, forbidden, notFound } from '../lib/errors';
import { authenticate } from '../middleware/auth.middleware';
import { logActivity } from '../services/activity.service';
import { emitToWorkspace, joinUserToWorkspaceRoom } from '../socket/io';
import { param } from '../lib/params';

const router: Router = Router();

function findInvite(token: string) {
  return prisma.invite.findUnique({
    where: { tokenHash: sha256(token) },
    include: {
      workspace: { select: { id: true, name: true, slug: true, _count: { select: { members: true } } } },
      createdBy: { select: { name: true } },
    },
  });
}

type InviteRecord = NonNullable<Awaited<ReturnType<typeof findInvite>>>;

function inviteProblem(invite: InviteRecord): string | null {
  if (invite.revokedAt) return 'This invite link has been revoked';
  if (invite.expiresAt.getTime() <= Date.now()) return 'This invite link has expired';
  if (invite.maxUses !== null && invite.uses >= invite.maxUses) return 'This invite link has reached its usage limit';
  return null;
}

/** Public preview so the invite page can show "Join <workspace>" before sign-in. */
router.get('/:token', async (req, res) => {
  const invite = await findInvite(param(req, 'token'));
  if (!invite) throw notFound('Invite not found');
  const problem = inviteProblem(invite);
  res.json({
    invite: {
      workspace: { id: invite.workspace.id, name: invite.workspace.name, memberCount: invite.workspace._count.members },
      role: invite.role,
      invitedBy: invite.createdBy.name,
      expiresAt: invite.expiresAt,
      valid: problem === null,
      reason: problem,
    },
  });
});

router.post('/:token/accept', authenticate, async (req, res) => {
  const invite = await findInvite(param(req, 'token'));
  if (!invite) throw notFound('Invite not found');

  const userId = req.user!.id;
  const workspaceId = invite.workspaceId;
  // Existing members go straight in, even if the link has since expired.
  const already = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  if (already) {
    return res.json({ workspaceId, alreadyMember: true });
  }

  const problem = inviteProblem(invite);
  if (problem) throw new AppError(410, problem);

  // Throwaway demo accounts are purged after a day; they must not join real teams.
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { isDemo: true } });
  if (!me || me.isDemo) throw forbidden('Create a free account to join this workspace');

  try {
    await prisma.$transaction(async (tx) => {
      // Consume one use atomically; fails if a parallel accept used the last slot.
      const consumed = await tx.invite.updateMany({
        where: {
          id: invite.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          ...(invite.maxUses !== null ? { uses: { lt: invite.maxUses } } : {}),
        },
        data: { uses: { increment: 1 } },
      });
      if (consumed.count === 0) throw new AppError(410, 'This invite link is no longer valid');

      const member = await tx.workspaceMember.create({
        data: { workspaceId, userId, role: invite.role },
        include: { user: { select: { name: true } } },
      });
      await logActivity(tx, {
        action: 'member.joined',
        entityType: 'WorkspaceMember',
        entityId: member.id,
        workspaceId,
        userId,
        metadata: { memberId: userId, name: member.user.name, role: invite.role, via: 'invite_link' },
      });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw conflict('You are already a member of this workspace');
    }
    throw err;
  }

  joinUserToWorkspaceRoom(userId, workspaceId);
  emitToWorkspace(workspaceId, 'workspace:changed', { workspaceId, scope: 'members' });
  return res.status(201).json({ workspaceId, alreadyMember: false });
});

export default router;
