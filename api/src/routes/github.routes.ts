import { Router, Request } from 'express';
import { Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { encrypt, randomToken } from '../lib/crypto';
import { forbidden, notFound } from '../lib/errors';
import { ALL_ROLES, EDITOR_ROLES, requireWorkspaceRole } from '../middleware/workspace.middleware';
import { parse } from '../middleware/validate';
import { githubIntegrationSchema } from '../schemas/project.schema';
import { param } from '../lib/params';

/** Mounted at /workspaces/:workspaceId/projects/:projectId/github */
const router: Router = Router({ mergeParams: true });

async function loadProject(req: Request) {
  const project = await prisma.project.findFirst({
    where: { id: param(req, 'projectId'), workspaceId: param(req, 'workspaceId') },
    select: { id: true, ownerId: true, key: true },
  });
  if (!project) throw notFound('Project not found in this workspace');
  return project;
}

function assertCanManage(req: Request, ownerId: string) {
  if (req.workspaceMember!.role !== Role.ADMIN && req.user!.id !== ownerId) {
    throw forbidden('Only the project owner or a workspace admin can manage the GitHub integration');
  }
}

const webhookUrl = (integrationId: string) => `${env.PUBLIC_API_URL}/webhooks/github/${integrationId}`;

router.get('/', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const project = await loadProject(req);
  const integration = await prisma.githubIntegration.findUnique({
    where: { projectId: project.id },
    select: {
      id: true,
      repoFullName: true,
      lastDeliveryAt: true,
      createdAt: true,
      deliveries: {
        select: { id: true, event: true, action: true, status: true, detail: true, receivedAt: true },
        orderBy: { receivedAt: 'desc' },
        take: 10,
      },
    },
  });
  res.json({
    integration: integration ? { ...integration, webhookUrl: webhookUrl(integration.id) } : null,
    projectKey: project.key,
  });
});

/**
 * Connect (or re-connect with a fresh secret). The secret is returned once so
 * the user can paste it into GitHub; it is stored AES-256-GCM encrypted.
 */
router.put('/', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const { repoFullName } = parse(githubIntegrationSchema, req.body);
  const project = await loadProject(req);
  assertCanManage(req, project.ownerId);

  const secret = randomToken(32);
  const integration = await prisma.githubIntegration.upsert({
    where: { projectId: project.id },
    create: { projectId: project.id, repoFullName, secretEncrypted: encrypt(secret), createdById: req.user!.id },
    update: { repoFullName, secretEncrypted: encrypt(secret) },
    select: { id: true, repoFullName: true, lastDeliveryAt: true, createdAt: true },
  });

  res.json({
    integration: { ...integration, webhookUrl: webhookUrl(integration.id), deliveries: [] },
    secret,
    projectKey: project.key,
  });
});

router.delete('/', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const project = await loadProject(req);
  assertCanManage(req, project.ownerId);
  await prisma.githubIntegration.deleteMany({ where: { projectId: project.id } });
  res.json({ message: 'GitHub integration removed' });
});

export default router;
