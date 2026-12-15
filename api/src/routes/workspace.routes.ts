import { Router, Request } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { randomToken, sha256 } from '../lib/crypto';
import { USER_PUBLIC_SELECT } from '../lib/serialize';
import { ADMIN_ONLY, ALL_ROLES, EDITOR_ROLES, requireWorkspaceRole } from '../middleware/workspace.middleware';
import { authenticate } from '../middleware/auth.middleware';
import { parse } from '../middleware/validate';
import {
  createInviteSchema,
  createLabelSchema,
  createWorkspaceSchema,
  deleteWorkspaceSchema,
  inviteMemberSchema,
  transferOwnershipSchema,
  updateLabelSchema,
  updateMemberSchema,
  updateWorkspaceSchema,
} from '../schemas/workspace.schema';
import { ACTIVITY_INCLUDE, logActivity } from '../services/activity.service';
import {
  closeWorkspaceRoom,
  emitToWorkspace,
  joinUserToWorkspaceRoom,
  removeUserFromWorkspaceRoom,
} from '../socket/io';
import projectRoutes from './project.routes';
import { param } from '../lib/params';

const router: Router = Router();

router.use(authenticate);
router.use('/:workspaceId/projects', projectRoutes);

const WORKSPACE_DETAIL_INCLUDE = {
  members: {
    include: { user: { select: USER_PUBLIC_SELECT } },
    orderBy: { joinedAt: 'asc' as const },
  },
  labels: { select: { id: true, name: true, color: true }, orderBy: { name: 'asc' as const } },
};

const wsId = (req: Request) => param(req, 'workspaceId');

// ─── Workspace CRUD ──────────────────────────────────────────────────────────

router.post('/', async (req, res) => {
  const { name, slug } = parse(createWorkspaceSchema, req.body);
  const userId = req.user!.id;

  if (await prisma.workspace.findUnique({ where: { slug }, select: { id: true } })) {
    throw conflict('A workspace with this slug already exists');
  }

  const workspace = await prisma.workspace.create({
    data: { name, slug, ownerId: userId, members: { create: { userId, role: Role.ADMIN } } },
    include: { members: true },
  });

  joinUserToWorkspaceRoom(userId, workspace.id);
  res.status(201).json({ workspace });
});

router.get('/', async (req, res) => {
  const userId = req.user!.id;
  const workspaces = await prisma.workspace.findMany({
    where: { members: { some: { userId } } },
    include: {
      members: { where: { userId }, select: { role: true, joinedAt: true } },
      _count: { select: { members: true, projects: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ workspaces });
});

router.get('/:workspaceId', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const workspace = await prisma.workspace.findUnique({ where: { id: wsId(req) }, include: WORKSPACE_DETAIL_INCLUDE });
  if (!workspace) throw notFound('Workspace not found');
  res.json({ workspace });
});

router.patch('/:workspaceId', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { name, slug } = parse(updateWorkspaceSchema, req.body);
  const workspaceId = wsId(req);

  if (slug) {
    const clash = await prisma.workspace.findFirst({ where: { slug, NOT: { id: workspaceId } }, select: { id: true } });
    if (clash) throw conflict('A workspace with this slug already exists');
  }

  const workspace = await prisma.workspace.update({
    where: { id: workspaceId },
    data: { ...(name !== undefined ? { name } : {}), ...(slug !== undefined ? { slug } : {}) },
    include: WORKSPACE_DETAIL_INCLUDE,
  });
  emitToWorkspace(workspaceId, 'workspace:updated', { workspace });
  res.json({ workspace });
});

/** Owner only. Requires typing the workspace name to confirm. */
router.delete('/:workspaceId', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { confirmName } = parse(deleteWorkspaceSchema, req.body);
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: wsId(req) } });
  if (workspace.ownerId !== req.user!.id) throw forbidden('Only the workspace owner can delete it');
  if (confirmName !== workspace.name) throw badRequest('Workspace name does not match');

  await prisma.workspace.delete({ where: { id: workspace.id } });
  closeWorkspaceRoom(workspace.id);
  res.json({ message: 'Workspace deleted' });
});

router.post('/:workspaceId/transfer', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { userId } = parse(transferOwnershipSchema, req.body);
  const workspaceId = wsId(req);
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  if (workspace.ownerId !== req.user!.id) throw forbidden('Only the workspace owner can transfer ownership');
  if (userId === workspace.ownerId) throw badRequest('That user already owns this workspace');

  const target = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  if (!target) throw notFound('That user is not a member of this workspace');

  await prisma.$transaction(async (tx) => {
    // The new owner must be able to administer the workspace.
    await tx.workspaceMember.update({ where: { id: target.id }, data: { role: Role.ADMIN } });
    await tx.workspace.update({ where: { id: workspaceId }, data: { ownerId: userId } });
    await logActivity(tx, {
      action: 'workspace.ownership_transferred',
      entityType: 'Workspace',
      entityId: workspaceId,
      workspaceId,
      userId: req.user!.id,
      metadata: { from: workspace.ownerId, to: userId },
    });
  });

  const updated = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, include: WORKSPACE_DETAIL_INCLUDE });
  emitToWorkspace(workspaceId, 'workspace:updated', { workspace: updated });
  res.json({ workspace: updated });
});

// ─── Members ─────────────────────────────────────────────────────────────────

/** Add an existing user by email (instant). For people without an account, use invite links. */
router.post('/:workspaceId/invite', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { email, role } = parse(inviteMemberSchema, req.body);
  const workspaceId = wsId(req);

  const targetUser = await prisma.user.findUnique({ where: { email } });
  if (!targetUser) throw notFound('User with this email not found');

  const existing = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: targetUser.id } },
  });
  if (existing) throw conflict('User is already a member of this workspace');

  const membership = await prisma.$transaction(async (tx) => {
    const created = await tx.workspaceMember.create({
      data: { workspaceId, userId: targetUser.id, role },
      include: { user: { select: USER_PUBLIC_SELECT } },
    });
    await logActivity(tx, {
      action: 'member.added',
      entityType: 'WorkspaceMember',
      entityId: created.id,
      workspaceId,
      userId: req.user!.id,
      metadata: { memberId: targetUser.id, name: targetUser.name, role },
    });
    return created;
  });

  joinUserToWorkspaceRoom(targetUser.id, workspaceId);
  res.status(201).json({ membership });
});

router.patch('/:workspaceId/members/:userId', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { role } = parse(updateMemberSchema, req.body);
  const workspaceId = wsId(req);
  const userId = param(req, 'userId');
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { ownerId: true } });
  if (userId === workspace.ownerId) throw forbidden("The owner's role can't be changed. Transfer ownership first.");

  const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  if (!member) throw notFound('Member not found');

  const updated = await prisma.$transaction(async (tx) => {
    const m = await tx.workspaceMember.update({
      where: { id: member.id },
      data: { role },
      include: { user: { select: USER_PUBLIC_SELECT } },
    });
    await logActivity(tx, {
      action: 'member.role_changed',
      entityType: 'WorkspaceMember',
      entityId: member.id,
      workspaceId,
      userId: req.user!.id,
      metadata: { memberId: userId, name: m.user.name, from: member.role, to: role },
    });
    return m;
  });
  res.json({ membership: updated });
});

/** Admins can remove anyone except the owner; any member can remove themselves (leave). */
router.delete('/:workspaceId/members/:userId', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const workspaceId = wsId(req);
  const userId = param(req, 'userId');
  const isSelf = userId === req.user!.id;
  if (!isSelf && req.workspaceMember!.role !== Role.ADMIN) throw forbidden('Only admins can remove other members');

  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { ownerId: true } });
  if (userId === workspace.ownerId) {
    throw forbidden(isSelf ? 'Transfer ownership before leaving this workspace' : 'The workspace owner cannot be removed');
  }

  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { user: { select: { name: true } } },
  });
  if (!member) throw notFound('Member not found');

  await prisma.$transaction(async (tx) => {
    // Unassign their open tasks in this workspace so nothing is silently orphaned.
    await tx.task.updateMany({ where: { workspaceId, assigneeId: userId }, data: { assigneeId: null } });
    await tx.workspaceMember.delete({ where: { id: member.id } });
    await logActivity(tx, {
      action: isSelf ? 'member.left' : 'member.removed',
      entityType: 'WorkspaceMember',
      entityId: member.id,
      workspaceId,
      userId: req.user!.id,
      metadata: { memberId: userId, name: member.user.name },
    });
  });

  removeUserFromWorkspaceRoom(userId, workspaceId);
  res.json({ message: isSelf ? 'You left the workspace' : 'Member removed' });
});

// ─── Invite links ────────────────────────────────────────────────────────────

const INVITE_SELECT = {
  id: true,
  role: true,
  expiresAt: true,
  maxUses: true,
  uses: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
} as const;

router.get('/:workspaceId/invites', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const invites = await prisma.invite.findMany({
    where: { workspaceId: wsId(req), revokedAt: null, expiresAt: { gt: new Date() } },
    select: INVITE_SELECT,
    orderBy: { createdAt: 'desc' },
  });
  res.json({ invites: invites.filter((i) => i.maxUses === null || i.uses < i.maxUses) });
});

/** The raw token is returned exactly once; only its hash is stored. */
router.post('/:workspaceId/invites', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const input = parse(createInviteSchema, req.body);
  const token = randomToken(24);
  const invite = await prisma.invite.create({
    data: {
      workspaceId: wsId(req),
      tokenHash: sha256(token),
      role: input.role,
      createdById: req.user!.id,
      expiresAt: new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000),
      maxUses: input.maxUses ?? null,
    },
    select: INVITE_SELECT,
  });
  res.status(201).json({ invite, url: `${env.WEB_URL}/invite/${token}` });
});

router.delete('/:workspaceId/invites/:inviteId', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { count } = await prisma.invite.updateMany({
    where: { id: param(req, 'inviteId'), workspaceId: wsId(req), revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) throw notFound('Invite not found');
  res.json({ message: 'Invite revoked' });
});

// ─── Labels ──────────────────────────────────────────────────────────────────

router.get('/:workspaceId/labels', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const labels = await prisma.label.findMany({
    where: { workspaceId: wsId(req) },
    select: { id: true, name: true, color: true, _count: { select: { tasks: true } } },
    orderBy: { name: 'asc' },
  });
  res.json({ labels });
});

router.post('/:workspaceId/labels', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const input = parse(createLabelSchema, req.body);
  const workspaceId = wsId(req);
  if (await prisma.label.findUnique({ where: { workspaceId_name: { workspaceId, name: input.name } } })) {
    throw conflict('A label with this name already exists');
  }
  const label = await prisma.label.create({
    data: { ...input, workspaceId },
    select: { id: true, name: true, color: true },
  });
  res.status(201).json({ label });
});

router.patch('/:workspaceId/labels/:labelId', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const input = parse(updateLabelSchema, req.body);
  const existing = await prisma.label.findFirst({ where: { id: param(req, 'labelId'), workspaceId: wsId(req) } });
  if (!existing) throw notFound('Label not found');
  const label = await prisma.label.update({
    where: { id: existing.id },
    data: input,
    select: { id: true, name: true, color: true },
  });
  res.json({ label });
});

router.delete('/:workspaceId/labels/:labelId', requireWorkspaceRole(ADMIN_ONLY), async (req, res) => {
  const { count } = await prisma.label.deleteMany({ where: { id: param(req, 'labelId'), workspaceId: wsId(req) } });
  if (count === 0) throw notFound('Label not found');
  res.json({ message: 'Label deleted' });
});

// ─── Workspace-wide activity feed ────────────────────────────────────────────

const activityQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  projectId: z.string().optional(),
});

router.get('/:workspaceId/activity', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const { cursor, limit, projectId } = parse(activityQuery, req.query);
  const rows = await prisma.activityLog.findMany({
    where: { workspaceId: wsId(req), ...(projectId ? { projectId } : {}) },
    include: ACTIVITY_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  // Attach human task keys (APP-12) so the feed can say which task changed.
  const taskIds = [...new Set(page.filter((a) => a.entityType === 'Task').map((a) => a.entityId))];
  const tasks = taskIds.length
    ? await prisma.task.findMany({ where: { id: { in: taskIds } }, select: { id: true, number: true, project: { select: { key: true } } } })
    : [];
  const keyById = new Map(tasks.map((t) => [t.id, `${t.project.key}-${t.number}`]));
  const activity = page.map((a) => {
    const meta = (a.metadata ?? {}) as Record<string, unknown>;
    const fallback = typeof meta['key'] === 'string' ? meta['key'] : null;
    return { ...a, taskKey: a.entityType === 'Task' ? (keyById.get(a.entityId) ?? fallback) : null };
  });
  res.json({ activity, pagination: { hasMore, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null } });
});

export default router;
