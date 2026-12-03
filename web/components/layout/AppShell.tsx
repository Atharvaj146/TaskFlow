'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Building2,
  Check,
  ChevronsUpDown,
  FolderKanban,
  KanbanSquare,
  LayoutGrid,
  LogOut,
  Menu,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiFetch } from '@/lib/api';
import { Project, Role, Workspace } from '@/types';
import { CreateWorkspaceModal } from './CreateWorkspaceModal';
import { RenameWorkspaceModal } from './RenameWorkspaceModal';
import { CreateProjectModal } from '@/components/projects/CreateProjectModal';

interface AppShellProps {
  workspaceId: string;
  workspaceName?: string;
  activeProjectId?: string;
  projects: Project[];
  currentRole?: Role;
  onProjectCreated?: (project: Project) => void;
  onWorkspaceUpdated?: (workspace: Workspace) => void;
  children: React.ReactNode;
}

const ROLE_BADGE_STYLES: Record<Role, string> = {
  ADMIN: 'bg-purple-100 text-purple-700',
  MEMBER: 'bg-brand-100 text-brand-700',
  VIEWER: 'bg-slate-100 text-slate-600',
};

export function AppShell({
  workspaceId,
  workspaceName,
  activeProjectId,
  projects,
  currentRole: propRole,
  onProjectCreated,
  onWorkspaceUpdated,
  children,
}: AppShellProps) {
  const { user, logout } = useAuth();
  const router = useRouter();

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [createWsOpen, setCreateWsOpen] = useState(false);
  const [renameWsOpen, setRenameWsOpen] = useState(false);
  const [createProjOpen, setCreateProjOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadWorkspaces() {
      try {
        const data = await apiFetch<{ workspaces: Workspace[] }>('/workspaces');
        if (active) {
          setWorkspaces(data.workspaces);
        }
      } catch {
        // Handled by parent page error states
      }
    }
    loadWorkspaces();
    return () => {
      active = false;
    };
  }, [workspaceId]);

  const activeWorkspace = workspaces.find((w) => w.id === workspaceId);
  const displayWorkspaceName = workspaceName ?? activeWorkspace?.name ?? 'Loading...';
  const currentRole = propRole ?? activeWorkspace?.members[0]?.role;
  const canCreateProject = currentRole === 'ADMIN' || currentRole === 'MEMBER';

  async function handleLogout() {
    await logout();
    router.push('/login');
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand header */}
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
            <KanbanSquare className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900">TaskFlow</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 md:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Workspace Switcher */}
      <div className="relative border-b border-slate-200 p-3">
        <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Workspace
        </p>
        <button
          type="button"
          onClick={() => setSwitcherOpen((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:bg-slate-100"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-600/10 text-brand-700">
              <Building2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {displayWorkspaceName}
              </p>
              {currentRole && (
                <span
                  className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_BADGE_STYLES[currentRole]}`}
                >
                  {currentRole}
                </span>
              )}
            </div>
          </div>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        {switcherOpen && (
          <div className="absolute left-3 right-3 top-[calc(100%-4px)] z-30 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
            <div className="max-h-56 overflow-y-auto space-y-0.5">
              {workspaces.map((ws) => {
                const isSelected = ws.id === workspaceId;
                const role = ws.members[0]?.role;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      setMobileOpen(false);
                      router.push(`/workspaces/${ws.id}`);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition ${
                      isSelected ? 'bg-brand-50 text-brand-700 font-medium' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <p className="truncate">{ws.name}</p>
                      {role && <span className="text-[11px] text-slate-400">{role}</span>}
                    </div>
                    {isSelected && <Check className="h-4 w-4 shrink-0 text-brand-600" />}
                  </button>
                );
              })}
            </div>
            <div className="mt-1 border-t border-slate-100 pt-1 space-y-0.5">
              {currentRole === 'ADMIN' && activeWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setRenameWsOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Rename Workspace
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSwitcherOpen(false);
                  setCreateWsOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-brand-600 transition hover:bg-brand-50"
              >
                <Plus className="h-3.5 w-3.5" />
                New Workspace
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Navigation & Projects */}
      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        <div>
          <Link
            href={`/workspaces/${workspaceId}`}
            onClick={() => setMobileOpen(false)}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
              !activeProjectId
                ? 'bg-brand-50 text-brand-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
            All Projects
          </Link>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Projects ({projects.length})
            </span>
            {canCreateProject && (
              <button
                type="button"
                onClick={() => setCreateProjOpen(true)}
                className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                title="Create project"
                aria-label="Create project"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {projects.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-slate-400">No projects yet</p>
          ) : (
            <nav className="space-y-0.5">
              {projects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                return (
                  <Link
                    key={proj.id}
                    href={`/workspaces/${workspaceId}/projects/${proj.id}`}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition ${
                      isActive
                        ? 'bg-brand-50 font-semibold text-brand-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FolderKanban className="h-4 w-4 shrink-0" />
                      <span className="truncate">{proj.name}</span>
                    </span>
                    {proj._count && (
                      <span className="ml-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                        {proj._count.tasks}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>
      </div>

      {/* User footer */}
      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 md:block">{sidebarContent}</aside>

      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-64 max-w-[80vw]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate text-sm font-semibold text-slate-900">
            {activeWorkspace?.name ?? 'TaskFlow'}
          </span>
          <div className="w-8" />
        </header>

        <main className="flex-1 overflow-x-hidden">{children}</main>
      </div>

      <CreateWorkspaceModal
        open={createWsOpen}
        onClose={() => setCreateWsOpen(false)}
        onCreated={(ws) => {
          setCreateWsOpen(false);
          setWorkspaces((prev) => [ws, ...prev]);
          router.push(`/workspaces/${ws.id}`);
        }}
      />

      <RenameWorkspaceModal
        workspace={activeWorkspace ?? null}
        open={renameWsOpen}
        onClose={() => setRenameWsOpen(false)}
        onUpdated={(updated) => {
          setRenameWsOpen(false);
          setWorkspaces((prev) =>
            prev.map((w) => (w.id === updated.id ? { ...w, name: updated.name, slug: updated.slug } : w))
          );
          onWorkspaceUpdated?.(updated);
        }}
      />

      <CreateProjectModal
        workspaceId={workspaceId}
        open={createProjOpen}
        onClose={() => setCreateProjOpen(false)}
        onCreated={(project) => {
          setCreateProjOpen(false);
          onProjectCreated?.(project);
          router.push(`/workspaces/${workspaceId}/projects/${project.id}`);
        }}
      />
    </div>
  );
}
