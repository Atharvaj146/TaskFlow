export type Role = 'ADMIN' | 'MEMBER' | 'VIEWER';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  createdAt?: string;
}

export interface WorkspaceMember {
  id?: string;
  workspaceId?: string;
  userId?: string;
  role: Role;
  joinedAt: string;
  user?: User;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  members: WorkspaceMember[];
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  workspaceId: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  owner?: User;
  _count?: {
    tasks: number;
  };
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  workspaceId: string;
  projectId: string;
  assigneeId: string | null;
  creatorId: string;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  assignee?: User | null;
  creator?: User;
}

export interface ActivityLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  workspaceId: string;
  userId: string;
  taskId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user?: User;
}

export interface PaginationMeta {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}
