'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Link2, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { LABEL_COLORS, LABEL_DOT, ROLE_HINT, ROLE_LABEL } from '@/lib/constants';
import { useAuth } from '@/components/providers/auth';
import { LAST_WORKSPACE_KEY, useMyRole } from '@/lib/hooks';
import { leavingWorkspaces } from '@/components/providers/socket';
import { qk, useInvites, useWorkspace } from '@/lib/queries';
import type { Label, LabelColor, Role, Workspace } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/app/page-header';
import { ConfirmDialog } from '@/components/app/dialogs';
import { CopyField, Row, Section, SettingsPage } from '@/components/app/settings';
import { Avatar, Skeleton } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';

const ROLES: Role[] = ['ADMIN', 'MEMBER', 'VIEWER'];

export default function WorkspaceSettings() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const { data: workspace } = useWorkspace(workspaceId);
  const { isAdmin, isOwner } = useMyRole(workspaceId);

  useEffect(() => {
    if (workspace && window.location.hash) document.querySelector(window.location.hash)?.scrollIntoView();
  }, [workspace]);

  return (
    <>
      <PageHeader>
        <h1 className="text-sm font-semibold">Workspace settings</h1>
      </PageHeader>
      {!workspace ? (
        <Skeleton className="m-6 h-64" />
      ) : (
        <SettingsPage>
          <General workspace={workspace} isAdmin={isAdmin} />
          <Members workspace={workspace} isAdmin={isAdmin} />
          {isAdmin && <Invites workspaceId={workspace.id} />}
          <Labels workspace={workspace} isAdmin={isAdmin} />
          <Danger workspace={workspace} isOwner={isOwner} />
        </SettingsPage>
      )}
    </>
  );
}

function useRefresh(workspaceId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: qk.workspace(workspaceId) });
    void qc.invalidateQueries({ queryKey: qk.workspaces });
  };
}

function General({ workspace, isAdmin }: { workspace: Workspace; isAdmin: boolean }) {
  const refresh = useRefresh(workspace.id);
  const [name, setName] = useState(workspace.name);
  const [slug, setSlug] = useState(workspace.slug);
  const [busy, setBusy] = useState(false);
  return (
    <Section title="General">
      <form
        className="space-y-4 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api(`/workspaces/${workspace.id}`, { method: 'PATCH', body: { name, slug } });
            refresh();
            toast.success('Workspace updated');
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="wname">
            <Input id="wname" value={name} disabled={!isAdmin} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Slug" htmlFor="wslug">
            <Input id="wslug" value={slug} disabled={!isAdmin} onChange={(e) => setSlug(e.target.value.toLowerCase())} className="font-mono" />
          </Field>
        </div>
        {isAdmin && (
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="primary" loading={busy} disabled={name === workspace.name && slug === workspace.slug}>
              Save changes
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

function Members({ workspace, isAdmin }: { workspace: Workspace; isAdmin: boolean }) {
  const { user } = useAuth();
  const router = useRouter();
  const refresh = useRefresh(workspace.id);
  const [removing, setRemoving] = useState<{ id: string; name: string; self: boolean } | null>(null);
  const [transferTo, setTransferTo] = useState<{ id: string; name: string } | null>(null);

  const setRole = async (userId: string, role: Role) => {
    try {
      await api(`/workspaces/${workspace.id}/members/${userId}`, { method: 'PATCH', body: { role } });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Section id="members" title="Members" description={`${workspace.members.length} ${workspace.members.length === 1 ? 'person' : 'people'} in ${workspace.name}.`}>
      {workspace.members.map((m) => {
        const isOwner = m.userId === workspace.ownerId;
        const isMe = m.userId === user?.id;
        return (
          <div key={m.id} className="flex items-center gap-3 border-b px-4 py-3 last:border-0">
            <Avatar user={m.user} size={28} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {m.user.name}
                {isMe && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">{m.user.email}</p>
            </div>
            {isOwner ? (
              <span className="text-xs text-muted-foreground">Owner</span>
            ) : (
              <Menu>
                <MenuTrigger asChild disabled={!isAdmin && !isMe}>
                  <Button size="sm" variant="ghost">
                    {ROLE_LABEL[m.role]}
                  </Button>
                </MenuTrigger>
                <MenuContent align="end" className="w-64">
                  {isAdmin &&
                    ROLES.map((r) => (
                      <MenuItem key={r} checked={m.role === r} onSelect={() => r !== m.role && setRole(m.userId, r)}>
                        <span>
                          <span className="block">{ROLE_LABEL[r]}</span>
                          <span className="block text-xs text-muted-foreground">{ROLE_HINT[r]}</span>
                        </span>
                      </MenuItem>
                    ))}
                  {isAdmin && user?.id === workspace.ownerId && (
                    <>
                      <MenuSeparator />
                      <MenuItem onSelect={() => setTransferTo({ id: m.userId, name: m.user.name })}>Make owner</MenuItem>
                    </>
                  )}
                  {(isAdmin || isMe) && (
                    <>
                      <MenuSeparator />
                      <MenuItem danger onSelect={() => setRemoving({ id: m.userId, name: m.user.name, self: isMe })}>
                        {isMe ? 'Leave workspace' : 'Remove from workspace'}
                      </MenuItem>
                    </>
                  )}
                </MenuContent>
              </Menu>
            )}
          </div>
        );
      })}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing?.self ? `Leave ${workspace.name}?` : `Remove ${removing?.name}?`}
        description={removing?.self ? 'You will lose access until someone invites you again.' : 'Their open tasks become unassigned and they lose access immediately.'}
        confirmLabel={removing?.self ? 'Leave' : 'Remove'}
        onConfirm={async () => {
          // Our own leave also triggers "access revoked": don't show that as an error.
          if (removing!.self) leavingWorkspaces.add(workspace.id);
          try {
            await api(`/workspaces/${workspace.id}/members/${removing!.id}`, { method: 'DELETE' });
          } catch (err) {
            leavingWorkspaces.delete(workspace.id);
            throw err;
          }
          if (removing!.self) {
            localStorage.removeItem(LAST_WORKSPACE_KEY);
            router.replace('/dashboard');
          }
          refresh();
        }}
      />
      <ConfirmDialog
        open={Boolean(transferTo)}
        onOpenChange={(o) => !o && setTransferTo(null)}
        title={`Make ${transferTo?.name} the owner?`}
        description="They will be able to delete the workspace. You stay an admin."
        confirmLabel="Transfer ownership"
        onConfirm={async () => {
          await api(`/workspaces/${workspace.id}/transfer`, { method: 'POST', body: { userId: transferTo!.id } });
          refresh();
        }}
      />
    </Section>
  );
}

function Invites({ workspaceId }: { workspaceId: string }) {
  const qc = useQueryClient();
  const { data: invites } = useInvites(workspaceId, true);
  const [role, setRole] = useState<Role>('MEMBER');
  const [maxUses, setMaxUses] = useState('');
  const [days, setDays] = useState('7');
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const res = await api<{ url: string }>(`/workspaces/${workspaceId}/invites`, {
        method: 'POST',
        body: { role, expiresInDays: Number(days), maxUses: maxUses ? Number(maxUses) : null },
      });
      setCreated(res.url);
      void qc.invalidateQueries({ queryKey: qk.invites(workspaceId) });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      await api(`/workspaces/${workspaceId}/invites/${id}`, { method: 'DELETE' });
      void qc.invalidateQueries({ queryKey: qk.invites(workspaceId) });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Section title="Invite links" description="Anyone with a link can join with the chosen role. Send it however you like — no email needed.">
      <div className="space-y-3 border-b p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <Field label="Role">
            <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Expires in">
            <Select value={days} onChange={(e) => setDays(e.target.value)}>
              {['1', '7', '30'].map((d) => (
                <option key={d} value={d}>
                  {d} day{d === '1' ? '' : 's'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Max uses">
            <Select value={maxUses} onChange={(e) => setMaxUses(e.target.value)}>
              <option value="">Unlimited</option>
              {['1', '5', '25'].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
          <Button variant="primary" loading={busy} onClick={create}>
            <Link2 className="h-3.5 w-3.5" /> Create link
          </Button>
        </div>
        {created && <CopyField value={created} onCopy={() => toast.success('Invite link copied')} />}
      </div>
      {invites?.length ? (
        invites.map((i) => (
          <Row
            key={i.id}
            title={`${ROLE_LABEL[i.role]} link`}
            description={`Expires ${formatDate(i.expiresAt)} · used ${i.uses}${i.maxUses ? ` of ${i.maxUses}` : ''} time${i.uses === 1 ? '' : 's'}${i.createdBy ? ` · by ${i.createdBy.name}` : ''}`}
          >
            <Button size="sm" variant="danger-ghost" onClick={() => revoke(i.id)}>
              Revoke
            </Button>
          </Row>
        ))
      ) : (
        <p className="p-4 text-sm text-muted-foreground">No active links.</p>
      )}
    </Section>
  );
}

function Labels({ workspace, isAdmin }: { workspace: Workspace; isAdmin: boolean }) {
  const refresh = useRefresh(workspace.id);
  const { canEdit } = useMyRole(workspace.id);
  const [name, setName] = useState('');
  const [color, setColor] = useState<LabelColor>('blue');

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/workspaces/${workspace.id}/labels`, { method: 'POST', body: { name, color } });
      setName('');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const recolor = async (label: Label, c: LabelColor) => {
    try {
      await api(`/workspaces/${workspace.id}/labels/${label.id}`, { method: 'PATCH', body: { color: c } });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const remove = async (label: Label) => {
    try {
      await api(`/workspaces/${workspace.id}/labels/${label.id}`, { method: 'DELETE' });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Section title="Labels" description="Shared across every project in this workspace.">
      {workspace.labels.map((l) => (
        <div key={l.id} className="flex items-center gap-3 border-b px-4 py-2.5">
          <Menu>
            <MenuTrigger disabled={!canEdit} className="rounded p-1 hover:bg-muted" aria-label="Change colour">
              <span className={cn('block h-3 w-3 rounded-full', LABEL_DOT[l.color])} />
            </MenuTrigger>
            <MenuContent className="grid min-w-0 grid-cols-5 gap-1 p-2">
              {LABEL_COLORS.map((c) => (
                <button key={c} onClick={() => recolor(l, c)} className="rounded p-1.5 hover:bg-muted" aria-label={c}>
                  <span className={cn('block h-3.5 w-3.5 rounded-full', LABEL_DOT[c], c === l.color && 'ring-2 ring-foreground ring-offset-2 ring-offset-card')} />
                </button>
              ))}
            </MenuContent>
          </Menu>
          <span className="flex-1 text-sm">{l.name}</span>
          {isAdmin && (
            <Button size="icon-sm" variant="ghost" aria-label={`Delete ${l.name}`} onClick={() => remove(l)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ))}
      {canEdit && (
        <form onSubmit={add} className="flex items-center gap-2 p-3">
          <Menu>
            <MenuTrigger className="rounded p-1.5 hover:bg-muted" aria-label="Pick colour">
              <span className={cn('block h-3 w-3 rounded-full', LABEL_DOT[color])} />
            </MenuTrigger>
            <MenuContent className="grid min-w-0 grid-cols-5 gap-1 p-2">
              {LABEL_COLORS.map((c) => (
                <button type="button" key={c} onClick={() => setColor(c)} className="rounded p-1.5 hover:bg-muted" aria-label={c}>
                  <span className={cn('block h-3.5 w-3.5 rounded-full', LABEL_DOT[c])} />
                </button>
              ))}
            </MenuContent>
          </Menu>
          <Input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="New label" className="flex-1" />
          <Button type="submit" size="md" disabled={!name.trim()}>
            Add
          </Button>
        </form>
      )}
      {!workspace.labels.length && !canEdit && <p className="p-4 text-sm text-muted-foreground">No labels.</p>}
    </Section>
  );
}

function Danger({ workspace, isOwner }: { workspace: Workspace; isOwner: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  if (!isOwner) return null;
  return (
    <Section title="Danger zone" danger>
      <Row title="Delete workspace" description="Permanently deletes every project, task, comment and invite in it.">
        <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
          Delete workspace
        </Button>
      </Row>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${workspace.name}?`}
        description="This cannot be undone. Everyone loses access immediately."
        requireText={workspace.name}
        confirmLabel="Delete workspace"
        onConfirm={async () => {
          leavingWorkspaces.add(workspace.id);
          try {
            await api(`/workspaces/${workspace.id}`, { method: 'DELETE', body: { confirmName: workspace.name } });
          } catch (err) {
            leavingWorkspaces.delete(workspace.id);
            throw err;
          }
          toast.success(`Deleted ${workspace.name}`);
          localStorage.removeItem(LAST_WORKSPACE_KEY);
          await qc.invalidateQueries({ queryKey: qk.workspaces });
          router.replace('/dashboard');
        }}
      />
    </Section>
  );
}
