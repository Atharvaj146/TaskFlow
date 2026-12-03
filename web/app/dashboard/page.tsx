'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Loader2, LogOut, Plus } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { apiFetch } from '@/lib/api';
import { Workspace } from '@/types';
import { CreateWorkspaceModal } from '@/components/layout/CreateWorkspaceModal';

export default function DashboardPage() {
  const { user, isLoading: authLoading, logout } = useAuth();
  const router = useRouter();

  const [checking, setChecking] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }

    let active = true;
    async function loadWorkspaces() {
      try {
        const data = await apiFetch<{ workspaces: Workspace[] }>('/workspaces');
        if (!active) return;
        const firstWorkspace = data.workspaces[0];
        if (firstWorkspace) {
          router.replace(`/workspaces/${firstWorkspace.id}`);
        } else {
          setChecking(false);
        }
      } catch {
        if (active) setChecking(false);
      }
    }

    loadWorkspaces();
    return () => {
      active = false;
    };
  }, [authLoading, user, router]);

  if (authLoading || checking) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
        <p className="mt-3 text-sm font-medium text-slate-500">Loading your workspaces...</p>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <Building2 className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Create your first workspace</h1>
        <p className="mt-2 text-sm text-slate-500">
          You don&apos;t belong to any workspace yet, <span className="font-medium text-slate-700">{user?.name}</span>. Create one to start managing projects and tasks.
        </p>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
        >
          <Plus className="h-4 w-4" />
          New Workspace
        </button>

        <button
          type="button"
          onClick={async () => {
            await logout();
            router.push('/login');
          }}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>

      <CreateWorkspaceModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreated={(ws) => {
          setShowCreateModal(false);
          router.push(`/workspaces/${ws.id}`);
        }}
      />
    </main>
  );
}
