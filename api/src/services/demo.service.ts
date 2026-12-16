import crypto from 'crypto';
import { NotificationType, Prisma, Priority, Role, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

/**
 * Builds a realistic sandbox: a small team, labels, two projects and ~30 days
 * of backdated history (status changes over time), so the board, time travel
 * and insights all have something meaningful to show from the first click.
 */

const DAY = 24 * 60 * 60 * 1000;
const id = () => crypto.randomUUID().replace(/-/g, '').slice(0, 25);

type Who = 'me' | 'priya' | 'marcus' | 'sofia' | null;
type LabelName = 'Bug' | 'Feature' | 'Design' | 'Infra' | 'Docs';

interface TaskSpec {
  title: string;
  description?: string;
  priority: Priority;
  labels: LabelName[];
  assignee: Who;
  creator?: Exclude<Who, null>;
  /** days ago the task was created */
  created: number;
  /** [status, daysAgo] in chronological order */
  moves?: Array<[TaskStatus, number]>;
  publicItem?: boolean;
  dueIn?: number;
}

const { TODO, IN_PROGRESS: DOING, IN_REVIEW: REVIEW, DONE } = TaskStatus;
const { LOW, MEDIUM, HIGH, URGENT } = Priority;

const APP_TASKS: TaskSpec[] = [
  { title: 'Set up CI pipeline for iOS and Android builds', priority: HIGH, labels: ['Infra'], assignee: 'marcus', created: 30, moves: [[DOING, 29], [REVIEW, 27], [DONE, 26]] },
  { title: 'Design onboarding flow (3 screens)', priority: HIGH, labels: ['Design'], assignee: 'sofia', created: 29, moves: [[DOING, 28], [REVIEW, 24], [DONE, 23]], publicItem: true },
  { title: 'Email + password sign-in', priority: URGENT, labels: ['Feature'], assignee: 'priya', created: 28, moves: [[DOING, 27], [REVIEW, 22], [DONE, 21]], publicItem: true },
  { title: 'Push notification service', description: 'Use APNs + FCM behind a single provider interface.', priority: HIGH, labels: ['Feature', 'Infra'], assignee: 'marcus', created: 27, moves: [[DOING, 21], [REVIEW, 15], [DOING, 14], [REVIEW, 12], [DONE, 11]], publicItem: true },
  { title: 'Crash on launch when offline (Android 12)', priority: URGENT, labels: ['Bug'], assignee: 'priya', created: 20, moves: [[DOING, 20], [REVIEW, 19], [DONE, 19]] },
  { title: 'Dark mode', priority: MEDIUM, labels: ['Feature', 'Design'], assignee: 'sofia', created: 25, moves: [[DOING, 16], [REVIEW, 9], [DONE, 7]], publicItem: true },
  { title: 'Offline mode for the task list', description: 'Cache the last 200 tasks locally and sync on reconnect.', priority: HIGH, labels: ['Feature'], assignee: 'me', created: 22, moves: [[DOING, 10], [REVIEW, 3]], publicItem: true },
  { title: 'App Store screenshots and listing copy', priority: MEDIUM, labels: ['Design', 'Docs'], assignee: 'sofia', created: 18, moves: [[DOING, 5]], dueIn: 4 },
  { title: 'Fix janky scroll on long lists', priority: HIGH, labels: ['Bug'], assignee: 'priya', created: 12, moves: [[DOING, 6], [REVIEW, 2]] },
  { title: 'Analytics events for the onboarding funnel', priority: MEDIUM, labels: ['Feature'], assignee: 'marcus', created: 14, moves: [[DOING, 4]] },
  { title: 'Home screen widget', priority: LOW, labels: ['Feature'], assignee: null, created: 16, publicItem: true },
  { title: 'Biometric unlock (Face ID / fingerprint)', priority: MEDIUM, labels: ['Feature'], assignee: 'priya', created: 11, publicItem: true, dueIn: 12 },
  { title: 'Accessibility audit (VoiceOver + TalkBack)', priority: HIGH, labels: ['Design'], assignee: 'sofia', created: 9, dueIn: 6 },
  { title: 'Rate-limit the sync endpoint', priority: MEDIUM, labels: ['Infra'], assignee: 'marcus', created: 8 },
  { title: 'Write release checklist', priority: LOW, labels: ['Docs'], assignee: 'me', created: 6, dueIn: -1 },
  { title: 'Calendar view for due dates', priority: LOW, labels: ['Feature'], assignee: null, created: 5, publicItem: true },
  { title: 'Reduce cold-start time below 1.5s', priority: HIGH, labels: ['Infra'], assignee: 'marcus', created: 3 },
  { title: 'Beta feedback round 1', priority: MEDIUM, labels: ['Docs'], assignee: 'me', created: 2, moves: [[DOING, 1]] },
];

const WEB_TASKS: TaskSpec[] = [
  { title: 'Audit current site performance (Lighthouse)', priority: MEDIUM, labels: ['Infra'], assignee: 'marcus', created: 26, moves: [[DOING, 25], [DONE, 23]] },
  { title: 'New pricing page', priority: HIGH, labels: ['Design', 'Feature'], assignee: 'sofia', created: 21, moves: [[DOING, 17], [REVIEW, 12], [DONE, 10]] },
  { title: 'Migrate blog to MDX', priority: LOW, labels: ['Docs'], assignee: 'me', created: 19, moves: [[DOING, 13], [DONE, 8]] },
  { title: 'Broken links on the careers page', priority: MEDIUM, labels: ['Bug'], assignee: 'priya', created: 9, moves: [[DOING, 8], [DONE, 8]] },
  { title: 'Homepage hero redesign', priority: HIGH, labels: ['Design'], assignee: 'sofia', created: 10, moves: [[DOING, 6], [REVIEW, 1]] },
  { title: 'Cookie consent banner', priority: MEDIUM, labels: ['Feature'], assignee: 'priya', created: 7, moves: [[DOING, 2]] },
  { title: 'SEO metadata for product pages', priority: LOW, labels: ['Feature'], assignee: null, created: 6 },
  { title: 'Customer logos section', priority: LOW, labels: ['Design'], assignee: 'sofia', created: 4 },
];

const FEEDBACK = [
  { title: 'Please add a Kanban widget for Android', body: 'Would love to see my tasks at a glance on the home screen.', authorName: 'Dana' },
  { title: 'Export tasks to CSV', body: null, authorName: null },
  { title: 'Keyboard shortcuts on iPad', body: 'Cmd+N for a new task would be great.', authorName: 'Leo' },
];

const LABELS: Array<{ name: LabelName; color: string }> = [
  { name: 'Bug', color: 'red' },
  { name: 'Feature', color: 'blue' },
  { name: 'Design', color: 'violet' },
  { name: 'Infra', color: 'teal' },
  { name: 'Docs', color: 'gray' },
];

/** Seed one workspace owned by `ownerId`. Teammates are throwaway users flagged like the owner. */
export async function seedDemoWorkspace(params: { ownerId: string; ownerName: string; suffix: string; isDemo: boolean }) {
  const { ownerId, suffix, isDemo } = params;
  const now = Date.now();
  const at = (daysAgo: number, jitterHours = 0) => new Date(now - daysAgo * DAY + jitterHours * 60 * 60 * 1000);

  const teammates = {
    priya: { id: id(), name: 'Priya Shah' },
    marcus: { id: id(), name: 'Marcus Lee' },
    sofia: { id: id(), name: 'Sofia Alvarez' },
  };
  const who = (w: Who): string | null => (w === null ? null : w === 'me' ? ownerId : teammates[w].id);

  const workspaceId = id();
  const labelIds = Object.fromEntries(LABELS.map((l) => [l.name, id()])) as Record<LabelName, string>;
  const projects = [
    { id: id(), name: 'Mobile App Launch', key: 'APP', description: 'Everything needed to ship v1.0 of the mobile app.', specs: APP_TASKS, public: true },
    { id: id(), name: 'Website Redesign', key: 'WEB', description: 'Refresh the marketing site before launch.', specs: WEB_TASKS, public: false },
  ];

  const tasks: Prisma.TaskCreateManyInput[] = [];
  const taskLabels: Prisma.TaskLabelCreateManyInput[] = [];
  const logs: Prisma.ActivityLogCreateManyInput[] = [];
  const taskIdByTitle = new Map<string, string>();

  for (const project of projects) {
    const columnCounters: Record<TaskStatus, number> = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    project.specs.forEach((spec, i) => {
      const taskId = id();
      taskIdByTitle.set(spec.title, taskId);
      const created = at(spec.created, (i % 5) + 1);
      const creatorId = who(spec.creator ?? 'me')!;
      const finalStatus = spec.moves?.at(-1)?.[0] ?? TODO;
      const doneAt = finalStatus === DONE ? at(spec.moves!.at(-1)![1], 3) : null;

      tasks.push({
        id: taskId,
        number: i + 1,
        title: spec.title,
        description: spec.description ?? null,
        status: finalStatus,
        priority: spec.priority,
        position: ++columnCounters[finalStatus] * 1024,
        workspaceId,
        projectId: project.id,
        assigneeId: who(spec.assignee),
        creatorId,
        dueDate: spec.dueIn !== undefined ? new Date(now + spec.dueIn * DAY) : null,
        isPublic: Boolean(spec.publicItem),
        completedAt: doneAt,
        createdAt: created,
        updatedAt: doneAt ?? created,
      });
      spec.labels.forEach((l) => taskLabels.push({ taskId, labelId: labelIds[l] }));

      logs.push({
        id: id(),
        action: 'task.created',
        entityType: 'Task',
        entityId: taskId,
        workspaceId,
        projectId: project.id,
        userId: creatorId,
        taskId,
        metadata: { title: spec.title, status: TODO, priority: spec.priority, assigneeId: who(spec.assignee), number: i + 1 },
        createdAt: created,
      });

      let prev: TaskStatus = TODO;
      (spec.moves ?? []).forEach(([to, daysAgo], j) => {
        logs.push({
          id: id(),
          action: 'task.status_changed',
          entityType: 'Task',
          entityId: taskId,
          workspaceId,
          projectId: project.id,
          userId: who(spec.assignee) ?? ownerId,
          taskId,
          metadata: { from: prev, to },
          createdAt: at(daysAgo, 2 + j * 2 + (i % 3)),
        });
        prev = to;
      });
    });
  }

  const comments = [
    { task: 'Offline mode for the task list', author: teammates.priya.id, body: 'Sync conflicts are resolved last-write-wins for now — flagging in case we want a merge UI later.', ago: 2 },
    { task: 'Offline mode for the task list', author: ownerId, body: 'Good call. Last-write-wins is fine for v1, let us revisit after beta feedback.', ago: 1.5 },
    { task: 'Fix janky scroll on long lists', author: teammates.marcus.id, body: 'Virtualising the list fixed it on my Pixel 6 — 60fps now.', ago: 1 },
  ];

  await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: Object.entries(teammates).map(([k, t]) => ({
        id: t.id,
        name: t.name,
        email: `${k}.${suffix}@demo.taskflow.dev`,
        isDemo,
      })),
    });
    await tx.workspace.create({
      data: {
        id: workspaceId,
        name: 'Acme Studio',
        slug: `acme-${suffix}`,
        ownerId,
        members: {
          create: [
            { userId: ownerId, role: Role.ADMIN },
            { userId: teammates.priya.id, role: Role.ADMIN },
            { userId: teammates.marcus.id, role: Role.MEMBER },
            { userId: teammates.sofia.id, role: Role.MEMBER },
          ],
        },
        labels: { create: LABELS.map((l) => ({ id: labelIds[l.name], name: l.name, color: l.color })) },
      },
    });
    for (const p of projects) {
      await tx.project.create({
        data: {
          id: p.id,
          name: p.name,
          key: p.key,
          description: p.description,
          taskCounter: p.specs.length,
          workspaceId,
          ownerId,
          isPublic: p.public,
          publicSlug: p.public ? `acme-${suffix}-${p.key.toLowerCase()}` : null,
          createdAt: at(31),
        },
      });
    }
    await tx.task.createMany({ data: tasks });
    await tx.taskLabel.createMany({ data: taskLabels });
    await tx.activityLog.createMany({ data: logs });
    await tx.comment.createMany({
      data: comments.map((c) => ({
        taskId: taskIdByTitle.get(c.task)!,
        authorId: c.author,
        body: c.body,
        createdAt: at(c.ago),
      })),
    });
    await tx.feedbackItem.createMany({
      data: FEEDBACK.map((f, i) => ({
        projectId: projects[0]!.id,
        title: f.title,
        body: f.body,
        authorName: f.authorName,
        sourceHash: 'seed',
        createdAt: at(3 - i),
      })),
    });
    // Seed a few public votes so the roadmap looks alive.
    const votable = tasks.filter((t) => t.isPublic && t.status !== DONE);
    await tx.roadmapVote.createMany({
      data: votable.flatMap((t, i) => Array.from({ length: 3 + ((i * 7) % 11) }, (_, v) => ({ taskId: t.id!, voterHash: `seed-${i}-${v}` }))),
    });
    await tx.notification.createMany({
      data: [
        {
          userId: ownerId,
          workspaceId,
          type: NotificationType.MENTION,
          actorId: teammates.priya.id,
          taskId: taskIdByTitle.get('Offline mode for the task list')!,
          data: { taskKey: 'APP-7', taskTitle: 'Offline mode for the task list', projectId: projects[0]!.id, excerpt: 'Sync conflicts are resolved last-write-wins for now…' },
          createdAt: at(2),
        },
        {
          userId: ownerId,
          workspaceId,
          type: NotificationType.FEEDBACK,
          actorId: null,
          data: { projectId: projects[0]!.id, projectName: 'Mobile App Launch', excerpt: FEEDBACK[0]!.title },
          createdAt: at(1),
        },
      ],
    });
  });

  return { workspaceId, projectIds: projects.map((p) => p.id) };
}

export async function createDemoAccount() {
  const suffix = crypto.randomBytes(4).toString('hex');
  const user = await prisma.user.create({
    data: { email: `demo.${suffix}@demo.taskflow.dev`, name: 'Demo User', isDemo: true },
  });
  const { workspaceId } = await seedDemoWorkspace({ ownerId: user.id, ownerName: user.name, suffix, isDemo: true });
  return { user, workspaceId };
}

/** Delete demo accounts (and everything they own) older than `maxAgeHours`. */
export async function purgeDemoAccounts(maxAgeHours = 24): Promise<number> {
  const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000);
  const users = await prisma.user.findMany({ where: { isDemo: true, createdAt: { lt: cutoff } }, select: { id: true }, take: 500 });
  if (users.length === 0) return 0;
  const ids = users.map((u) => u.id);

  try {
    await prisma.$transaction([
      prisma.workspace.deleteMany({ where: { ownerId: { in: ids } } }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
    return ids.length;
  } catch (err) {
    // A demo user created data in a real workspace: keep the history, strip the identity.
    logger.warn({ err }, 'demo purge fell back to anonymisation');
    await prisma.workspace.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.workspaceMember.deleteMany({ where: { userId: { in: ids } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.task.updateMany({ where: { assigneeId: { in: ids } }, data: { assigneeId: null } });
    for (const id of ids) {
      await prisma.user.update({
        where: { id },
        data: { isDemo: false, name: 'Deleted user', password: null, email: `deleted+${id}@deleted.taskflow` },
      });
    }
    return 0;
  }
}
