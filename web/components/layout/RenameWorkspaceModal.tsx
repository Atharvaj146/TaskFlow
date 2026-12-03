'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useToast } from '@/components/ui/ToastProvider';
import { Workspace } from '@/types';

interface RenameWorkspaceModalProps {
  workspace: Pick<Workspace, 'id' | 'name' | 'slug'> | null;
  open: boolean;
  onClose: () => void;
  onUpdated: (workspace: Workspace) => void;
}

export function RenameWorkspaceModal({
  workspace,
  open,
  onClose,
  onUpdated,
}: RenameWorkspaceModalProps) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && workspace) {
      setName(workspace.name);
      setSlug(workspace.slug);
      setError(null);
    }
  }, [open, workspace]);

  if (!open || !workspace) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setError(null);
    setSubmitting(true);

    try {
      const data = await apiFetch<{ workspace: Workspace }>(`/workspaces/${workspace.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
        }),
      });
      toast.success('Workspace renamed', `Updated to ${data.workspace.name}.`);
      onUpdated(data.workspace);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update workspace');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Rename Workspace</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="rename-ws-name" className="mb-1.5 block text-sm font-medium text-slate-700">
              Workspace Name
            </label>
            <input
              id="rename-ws-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <div>
            <label htmlFor="rename-ws-slug" className="mb-1.5 block text-sm font-medium text-slate-700">
              URL Slug
            </label>
            <input
              id="rename-ws-slug"
              type="text"
              required
              pattern="^[a-z0-9-]+$"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
            <p className="mt-1 text-xs text-slate-400">Lowercase letters, numbers, and hyphens only.</p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
