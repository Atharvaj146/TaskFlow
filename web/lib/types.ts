export type Role = 'ADMIN' | 'MEMBER' | 'VIEWER';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type LabelColor = 'gray' | 'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'indigo' | 'violet' | 'pink';
export type NotificationType = 'MENTION' | 'ASSIGNED' | 'COMMENT' | 'FEEDBACK';

export interface UserSummary {
  id: string;
  name: string;
  email?: string;
  avatarUrl: string | null;
}

export interface User extends UserSummary {
  email: string;
  githubLogin: string | null;
  isDemo: boolean;
  hasPassword: boolean;
  createdAt?: string;
}

export interface Label {
  id: string;
  name: string;
  color: LabelColor;
}

export interface Member {
  id: string;
  role: Role;
  joinedAt: string;
  userId: string;
  user: UserSummary & { email: string };
}

export interface WorkspaceListItem {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  createdAt: string;
  members: Array<{ role: Role; joinedAt: string }>;
  _count: { members: number; projects: number };
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  createdAt: string;
  members: Member[];
  labels: Label[];
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  key: string;
  workspaceId: string;
  ownerId: string;
  isPublic: boolean;
  publicSlug: string | null;
  acceptFeedback: boolean;
  createdAt: string;
  updatedAt: string;
  owner: UserSummary;
  github: { repoFullName: string } | null;
  _count: { tasks: number; feedback: number };
}

export interface GithubLink {
  id: string;
  number: number;
  title: string;
  url: string;
  state: 'open' | 'closed' | 'merged' | 'draft';
  repoFullName: string;
}

export interface Task {
  id: string;
  key: string;
  number: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  position: number;
  version: number;
  isPublic: boolean;
  dueDate: string | null;
  completedAt: string | null;
  projectId: string;
  workspaceId: string;
  assigneeId: string | null;
  creatorId: string;
  assignee: UserSummary | null;
  creator: UserSummary;
  labels: Label[];
  githubLinks: GithubLink[];
  commentCount: number;
  voteCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Board {
  tasks: Task[];
  counts: Record<TaskStatus, number>;
}

export interface Comment {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: UserSummary;
}

export interface Activity {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  projectId: string | null;
  user: UserSummary | null;
  /** Present on workspace feed entries about a task. */
  taskKey?: string | null;
}

export interface Notification {
  id: string;
  type: NotificationType;
  workspaceId: string;
  taskId: string | null;
  data: { taskKey?: string; taskTitle?: string; projectId?: string; projectName?: string; excerpt?: string } | null;
  readAt: string | null;
  createdAt: string;
  actor: UserSummary | null;
}

export interface Invite {
  id: string;
  role: Role;
  expiresAt: string;
  maxUses: number | null;
  uses: number;
  createdAt: string;
  createdBy?: UserSummary;
}

export interface FeedbackItem {
  id: string;
  title: string;
  body: string | null;
  authorName: string | null;
  status: 'NEW' | 'ACCEPTED' | 'DECLINED';
  createdAt: string;
  taskId: string | null;
}

export interface Insights {
  range: { days: number; from: string; to: string };
  summary: { open: number; overdue: number; completed: number; created: number };
  cycleTime: { samples: number; p50Hours: number | null; p85Hours: number | null };
  leadTime: { samples: number; p50Hours: number | null; p85Hours: number | null };
  timeInStatus: Record<'TODO' | 'IN_PROGRESS' | 'IN_REVIEW', { avgHours: number | null; samples: number }>;
  throughput: Array<{ week: string; done: number }>;
  flow: Array<{ date: string } & Record<TaskStatus, number>>;
  workload: Array<{ user: UserSummary | null; open: number }>;
}

export interface HistoryEvent {
  id: string;
  taskId: string;
  action: string;
  at: string;
  actorId: string | null;
  metadata: Record<string, unknown> | null;
}

export interface History {
  projectKey: string;
  start: string;
  end: string;
  truncated: boolean;
  users: UserSummary[];
  events: HistoryEvent[];
}

export interface GithubIntegration {
  id: string;
  repoFullName: string;
  lastDeliveryAt: string | null;
  createdAt: string;
  webhookUrl: string;
  deliveries: Array<{ id: string; event: string; action: string | null; status: string; detail: string | null; receivedAt: string }>;
}

export interface RoadmapItem {
  id: string;
  key: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  completedAt: string | null;
  updatedAt: string;
  labels: Label[];
  votes: number;
}

export interface Roadmap {
  roadmap: { name: string; description: string | null; workspaceName: string; acceptFeedback: boolean; updatedAt: string };
  columns: { planned: RoadmapItem[]; inProgress: RoadmapItem[]; shipped: RoadmapItem[] };
}
