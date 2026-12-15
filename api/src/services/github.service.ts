import crypto from 'crypto';
import { Prisma, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { decrypt, safeEqual } from '../lib/crypto';
import { logger } from '../lib/logger';
import { serializeTask, TASK_INCLUDE } from '../lib/serialize';
import { emitToWorkspace } from '../socket/io';
import { logActivity } from './activity.service';
import { topOfColumn } from './task.service';

/** GitHub signs the raw body with the webhook secret: `sha256=<hex hmac>`. */
export function verifySignature(secret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqual(expected, header);
}

/**
 * Find task keys for this project in a PR's title, body and branch name.
 * Matches "WEB-42", "web-42" and branch names like "feat/web-42-login".
 */
export function extractTaskNumbers(projectKey: string, ...texts: Array<string | null | undefined>): number[] {
  const pattern = new RegExp(`(?:^|[^A-Za-z0-9])${projectKey}-(\\d{1,7})(?![0-9])`, 'gi');
  const found = new Set<number>();
  for (const text of texts) {
    if (!text) continue;
    for (const m of text.matchAll(pattern)) found.add(Number(m[1]));
  }
  return [...found];
}

interface PullRequestPayload {
  action: string;
  repository?: { full_name?: string };
  sender?: { login?: string };
  pull_request?: {
    number: number;
    title: string;
    body: string | null;
    html_url: string;
    draft?: boolean;
    merged?: boolean;
    state: 'open' | 'closed';
    user?: { login?: string };
    head?: { ref?: string };
  };
}

function prState(pr: NonNullable<PullRequestPayload['pull_request']>): string {
  if (pr.merged) return 'merged';
  if (pr.state === 'closed') return 'closed';
  return pr.draft ? 'draft' : 'open';
}

/**
 * Status automation rules:
 *  - PR opened / reopened / ready for review → task moves to IN_REVIEW (from TODO or IN_PROGRESS)
 *  - PR merged                               → task moves to DONE
 *  - PR closed without merge / draft / edit  → link updated, status untouched
 */
function targetStatus(action: string, pr: NonNullable<PullRequestPayload['pull_request']>, current: TaskStatus): TaskStatus | null {
  if (action === 'closed' && pr.merged) return current === TaskStatus.DONE ? null : TaskStatus.DONE;
  if (['opened', 'reopened', 'ready_for_review'].includes(action) && !pr.draft) {
    return current === TaskStatus.TODO || current === TaskStatus.IN_PROGRESS ? TaskStatus.IN_REVIEW : null;
  }
  return null;
}

export type DeliveryOutcome = { status: 'processed' | 'ignored' | 'duplicate'; detail: string };

export async function handleDelivery(params: {
  integrationId: string;
  deliveryId: string;
  event: string;
  signature: string | undefined;
  rawBody: Buffer;
}): Promise<DeliveryOutcome | { status: 'unauthorized' } | { status: 'not_found' }> {
  const integration = await prisma.githubIntegration.findUnique({
    where: { id: params.integrationId },
    include: { project: { select: { id: true, key: true, workspaceId: true } } },
  });
  if (!integration) return { status: 'not_found' };

  if (!verifySignature(decrypt(integration.secretEncrypted), params.rawBody, params.signature)) {
    logger.warn({ integrationId: integration.id }, 'github webhook rejected: bad signature');
    return { status: 'unauthorized' };
  }

  // Idempotency: GitHub retries and manual redeliveries reuse the delivery id.
  try {
    await prisma.webhookDelivery.create({
      data: { deliveryId: params.deliveryId, integrationId: integration.id, event: params.event, status: 'received' },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return { status: 'duplicate', detail: 'Delivery already processed' };
    }
    throw err;
  }

  const finish = async (outcome: DeliveryOutcome, action?: string) => {
    await prisma.webhookDelivery.update({
      where: { deliveryId: params.deliveryId },
      data: { status: outcome.status, detail: outcome.detail, action: action ?? null },
    });
    await prisma.githubIntegration.update({ where: { id: integration.id }, data: { lastDeliveryAt: new Date() } });
    return outcome;
  };

  if (params.event === 'ping') return finish({ status: 'processed', detail: 'Webhook connected' });
  if (params.event !== 'pull_request') return finish({ status: 'ignored', detail: `Event "${params.event}" is not used` });

  let payload: PullRequestPayload;
  try {
    payload = JSON.parse(params.rawBody.toString('utf8')) as PullRequestPayload;
  } catch {
    return finish({ status: 'ignored', detail: 'Payload is not valid JSON' });
  }

  const pr = payload.pull_request;
  if (!pr) return finish({ status: 'ignored', detail: 'No pull_request in payload' }, payload.action);
  if (payload.repository?.full_name?.toLowerCase() !== integration.repoFullName.toLowerCase()) {
    return finish({ status: 'ignored', detail: `Repository ${payload.repository?.full_name} is not linked` }, payload.action);
  }

  const { project } = integration;
  const numbers = extractTaskNumbers(project.key, pr.title, pr.body, pr.head?.ref);
  if (numbers.length === 0) {
    return finish({ status: 'ignored', detail: `No ${project.key}-<number> reference found` }, payload.action);
  }

  const tasks = await prisma.task.findMany({ where: { projectId: project.id, number: { in: numbers } } });
  const moved: string[] = [];

  for (const task of tasks) {
    const to = targetStatus(payload.action, pr, task.status);
    const key = `${project.key}-${task.number}`;

    const result = await prisma.$transaction(async (tx) => {
      const existingLink = await tx.githubLink.findUnique({
        where: { taskId_repoFullName_number: { taskId: task.id, repoFullName: integration.repoFullName, number: pr.number } },
      });
      await tx.githubLink.upsert({
        where: { taskId_repoFullName_number: { taskId: task.id, repoFullName: integration.repoFullName, number: pr.number } },
        create: {
          taskId: task.id,
          repoFullName: integration.repoFullName,
          number: pr.number,
          title: pr.title.slice(0, 300),
          url: pr.html_url,
          state: prState(pr),
          author: pr.user?.login ?? null,
        },
        update: { title: pr.title.slice(0, 300), state: prState(pr) },
      });

      const meta = { source: 'github', pr: pr.number, prUrl: pr.html_url, actor: payload.sender?.login ?? null };
      if (!existingLink) {
        await logActivity(tx, {
          action: 'task.github_linked',
          entityType: 'Task',
          entityId: task.id,
          workspaceId: project.workspaceId,
          projectId: project.id,
          userId: null,
          taskId: task.id,
          metadata: { ...meta, title: pr.title },
        });
      }

      if (to) {
        // Same compare-and-swap as user edits: never clobber a concurrent change.
        const { count } = await tx.task.updateMany({
          where: { id: task.id, version: task.version },
          data: {
            status: to,
            position: await topOfColumn(tx, project.id, to, task.id),
            version: { increment: 1 },
            completedAt: to === TaskStatus.DONE ? new Date() : null,
          },
        });
        if (count === 1) {
          await logActivity(tx, {
            action: 'task.status_changed',
            entityType: 'Task',
            entityId: task.id,
            workspaceId: project.workspaceId,
            projectId: project.id,
            userId: null,
            taskId: task.id,
            metadata: { from: task.status, to, ...meta },
          });
        }
        return { movedTo: count === 1 ? to : null };
      }
      return { movedTo: null };
    });

    const fresh = serializeTask(await prisma.task.findUniqueOrThrow({ where: { id: task.id }, include: TASK_INCLUDE }));
    if (result.movedTo) {
      moved.push(`${key} → ${result.movedTo}`);
      emitToWorkspace(project.workspaceId, 'task:moved', {
        task: fresh,
        fromStatus: task.status,
        toStatus: result.movedTo,
        projectId: project.id,
        workspaceId: project.workspaceId,
        actorId: null,
      });
    } else {
      emitToWorkspace(project.workspaceId, 'task:updated', {
        task: fresh,
        projectId: project.id,
        workspaceId: project.workspaceId,
        actorId: null,
      });
    }
  }

  const linked = tasks.map((t) => `${project.key}-${t.number}`).join(', ');
  return finish(
    { status: 'processed', detail: moved.length ? `Linked ${linked}; moved ${moved.join(', ')}` : `Linked ${linked || 'no matching tasks'}` },
    payload.action
  );
}
