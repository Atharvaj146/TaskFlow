'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowRight,
  FolderKanban,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useToast } from '@/components/ui/ToastProvider';
import { apiFetch, ApiError } from '@/lib/api';
import { Project, Role, Workspace, WorkspaceMember } from '@/types';
import { AppShell } from '@/components/layout/AppShell';
import { CreateProjectModal } from '@/components/projects/CreateProjectModal';
import { InviteMemberModal } from '@/components/layout/InviteMemberModal';
import { RenameWorkspaceModal } from '@/components/layout/RenameWorkspaceModal';

export default function WorkspaceProjectsPage() {
  const params = useParams<{ workspaceId: string }>();
  const workspaceId = params.workspaceId;
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const toast = useToast();

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createProjOpen, setCreateProjOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }

    let active = true;
    async function loadWorkspaceData() {
      setLoading(true);
      setError(null);
      try {
        const [wsRes, projRes] = await Promise.all([
          apiFetch<{ workspace: Workspace }>(`/workspaces/${workspaceId}`),
          apiFetch<{ projects: Project[] }>(`/workspaces/${workspaceId}/projects`),
        ]);
        if (!active) return;
        setWorkspace(wsRes.workspace);
        setProjects(projRes.projects);
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load workspace');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadWorkspaceData();
    return () => {
      active = false;
    };
  }, [authLoading, user, workspaceId, router]);

  const currentMember = workspace?.members.find((m) => m.user?.id === user?.id || m.userId === user?.id);
  const currentRole: Role | undefined = currentMember?.role;
  const canModify = currentRole === 'ADMIN' || currentRole === 'MEMBER';
  const isAdmin = currentRole === 'ADMIN';

  async function handleDeleteProject(project: Project) {
    try {
      await apiFetch(`/workspaces/${workspaceId}/projects/${project.id}`, {
        method: 'DELETE',
      });
      setProjects((prev) => prev.filter((p) => p.id !== project.id));
      toast.success('Project deleted', `${project.name} was removed.`);
    } catch (err) {
      toast.error(
        'Cannot delete project',
        err instanceof ApiError ? err.message : 'Something went wrong'
      );
    }
  }

  function handleMemberInvited(member: WorkspaceMember) {
    setInviteOpen(false);
    setWorkspace((prev) =>
      prev ? { ...prev, members: [...prev.members, member] } : prev
    );
  }

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <p className="text-lg font-semibold text-slate-900">Unable to load workspace</p>
        <p className="mt-1 text-sm text-red-600">{error ?? 'Workspace not found'}</p>
        <Link
          href="/dashboard"
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <AppShell
      workspaceId={workspaceId}
      workspaceName={workspace.name}
      projects={projects}
      currentRole={currentRole}
      onProjectCreated={(proj) => setProjects((prev) => [proj, ...prev])}
      onWorkspaceUpdated={(updated) => setWorkspace(updated)}
    >
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {workspace.name}
              </h1>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setRenameOpen(true)}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                  title="Rename workspace"
                  aria-label="Rename workspace"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
              {currentRole && (
                <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {currentRole}
                </span>
              )}
            </div>
            <p className="mt-1 flex items-center gap-3 text-sm text-slate-500">
              <span className="font-mono text-xs text-slate-400">/{workspace.slug}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {workspace.members.length} {workspace.members.length === 1 ? 'member' : 'members'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setInviteOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
              >
                <UserPlus className="h-4 w-4" />
                Invite Member
              </button>
            )}
            {canModify && (
              <button
                type="button"
                onClick={() => setCreateProjOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" />
                New Project
              </button>
            )}
          </div>
        </div>

        {/* Projects Grid */}
        {projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <FolderKanban className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">No projects in this workspace</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              {canModify
                ? 'Create your first project to start organizing tasks on a Kanban board.'
                : 'Ask a workspace admin or member to create a project.'}
            </p>
            {canModify && (
              <button
                type="button"
                onClick={() => setCreateProjOpen(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" />
                Create Project
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <div
                key={project.id}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-300 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/workspaces/${workspaceId}/projects/${project.id}`}
                      className="flex items-center gap-2.5 text-base font-semibold text-slate-900 group-hover:text-brand-600"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                        <FolderKanban className="h-4 w-4" />
                      </span>
                      <span className="line-clamp-1">{project.name}</span>
                    </Link>
                    {canModify && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProject(project)}
                        className="rounded-lg p-1.5 text-slate-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                        title="Delete project"
                        aria-label={`Delete ${project.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <p className="mt-3 line-clamp-2 text-sm text-slate-500">
                    {project.description || 'No description provided.'}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                  <span>{project._count?.tasks ?? 0} tasks</span>
                  <Link
                    href={`/workspaces/${workspaceId}/projects/${project.id}`}
                    className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700"
                  >
                    Open board
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Members Strip */}
        <section className="mt-10 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Workspace Members</h2>
          <div className="mt-3 flex flex-wrap gap-2.5">
            {workspace.members.map((m, idx) => (
              <div
                key={m.id ?? m.user?.id ?? idx}
                className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                  {(m.user?.name ?? 'U').charAt(0).toUpperCase()}
                </span>
                <span className="font-medium text-slate-800">{m.user?.name ?? m.user?.email}</span>
                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-200">
                  {m.role}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <CreateProjectModal
        workspaceId={workspaceId}
        open={createProjOpen}
        onClose={() => setCreateProjOpen(false)}
        onCreated={(proj) => {
          setCreateProjOpen(false);
          setProjects((prev) => [proj, ...prev]);
        }}
      />

      <InviteMemberModal
        workspaceId={workspaceId}
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onInvited={handleMemberInvited}
      />

      <RenameWorkspaceModal
        workspace={workspace}
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        onUpdated={(updated) => {
          setRenameOpen(false);
          setWorkspace(updated);
        }}
      />
    </AppShell>
  );
}
