'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  ArrowRight,
  ChevronsUpDown,
  FlaskConical,
  Globe,
  Home,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  UserCog,
} from 'lucide-react';
import { useAuth } from '@/components/providers/auth';
import { useSocketStatus } from '@/components/providers/socket';
import { useMyRole } from '@/lib/hooks';
import { useProjects, useWorkspace, useWorkspaces } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Avatar, Kbd } from '@/components/ui/atoms';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Tooltip } from '@/components/ui/menu';
import { CreateProjectDialog, CreateWorkspaceDialog } from './dialogs';
import { NotificationsButton } from './notifications';
import { openCommandPalette } from './command-palette';

function NavLink({ href, icon: Icon, children, active }: { href: string; icon: typeof Home; children: React.ReactNode; active: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        'flex h-7 items-center gap-2 rounded-md px-2 text-sm transition-colors',
        active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      <Icon className="h-4 w-4" />
      {children}
    </Link>
  );
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { connected } = useSocketStatus();
  const { data: workspaces } = useWorkspaces();
  const { data: workspace } = useWorkspace(workspaceId);
  const { data: projects } = useProjects(workspaceId);
  const { canEdit } = useMyRole(workspaceId);
  const [newWorkspace, setNewWorkspace] = useState(false);
  const [newProject, setNewProject] = useState(false);

  return (
    <aside className="flex h-full w-60 flex-col border-r bg-subtle" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate?.()}>
      {/* Workspace switcher */}
      <div className="p-2">
        <Menu>
          <MenuTrigger asChild>
            <button className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted data-[state=open]:bg-muted">
              <span className="flex h-5 w-5 items-center justify-center rounded bg-foreground text-2xs font-semibold text-background">
                {workspace?.name?.[0]?.toUpperCase() ?? '·'}
              </span>
              <span className="flex-1 truncate text-sm font-semibold">{workspace?.name ?? '…'}</span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </MenuTrigger>
          <MenuContent className="w-56">
            <MenuLabel>Workspaces</MenuLabel>
            {workspaces?.map((w) => (
              <MenuItem key={w.id} checked={w.id === workspaceId} onSelect={() => router.push(`/w/${w.id}`)}>
                <span className="truncate">{w.name}</span>
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem onSelect={() => setNewWorkspace(true)}>
              <Plus className="h-4 w-4" /> New workspace
            </MenuItem>
            <MenuItem onSelect={() => router.push(`/w/${workspaceId}/settings`)}>
              <Settings className="h-4 w-4" /> Workspace settings
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>

      <nav className="space-y-0.5 px-2">
        <button
          onClick={openCommandPalette}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Search className="h-4 w-4" />
          <span className="flex-1 text-left">Search</span>
          <Kbd>⌘K</Kbd>
        </button>
        <NotificationsButton />
        <NavLink href={`/w/${workspaceId}`} icon={Home} active={pathname === `/w/${workspaceId}`}>
          Overview
        </NavLink>
      </nav>

      {/* Projects */}
      <div className="mt-5 flex items-center justify-between px-4 pb-1">
        <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Projects</span>
        {canEdit && (
          <Tooltip content="New project">
            <button onClick={() => setNewProject(true)} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      <div className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-2">
        {projects?.map((p) => (
          <Link
            key={p.id}
            href={`/w/${workspaceId}/p/${p.id}`}
            className={cn(
              'group flex h-7 items-center gap-2 rounded-md px-2 text-sm',
              p.id === projectId ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <span className="w-9 shrink-0 font-mono text-2xs text-muted-foreground">{p.key}</span>
            <span className="flex-1 truncate">{p.name}</span>
            {p.isPublic && <Globe className="h-3 w-3 text-muted-foreground/70" aria-label="Public roadmap" />}
            {p._count.feedback > 0 && (
              <span className="tabular rounded-full bg-accent/15 px-1.5 text-2xs font-medium text-accent">{p._count.feedback}</span>
            )}
          </Link>
        ))}
        {projects?.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No projects yet.</p>}
      </div>

      {user?.isDemo && (
        <div className="mx-2 mb-2 rounded-md border border-dashed bg-card p-2.5 text-xs text-muted-foreground">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
            <FlaskConical className="h-3.5 w-3.5" /> Demo sandbox
          </div>
          Everything here is yours to break. It disappears after 24 hours.
          <Link href="/register" className="mt-2 flex items-center gap-1 font-medium text-foreground hover:underline">
            Create your free account <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      )}

      {/* User */}
      <div className="border-t p-2">
        <Menu>
          <MenuTrigger asChild>
            <button className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted data-[state=open]:bg-muted">
              <Avatar user={user} size={22} />
              <span className="flex-1 truncate text-sm">{user?.name}</span>
              <Tooltip content={connected ? 'Live — changes sync instantly' : 'Reconnecting…'}>
                <span className={cn('h-1.5 w-1.5 rounded-full', connected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse')} />
              </Tooltip>
            </button>
          </MenuTrigger>
          <MenuContent className="w-56" align="start">
            <MenuLabel>{user?.email}</MenuLabel>
            <MenuItem onSelect={() => router.push('/settings')}>
              <UserCog className="h-4 w-4" /> Account settings
            </MenuItem>
            <MenuSeparator />
            <MenuLabel>Theme</MenuLabel>
            {(
              [
                ['light', Sun, 'Light'],
                ['dark', Moon, 'Dark'],
                ['system', Monitor, 'System'],
              ] as const
            ).map(([value, Icon, label]) => (
              <MenuItem key={value} checked={theme === value} onSelect={() => setTheme(value)}>
                <Icon className="h-4 w-4" /> {label}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem
              onSelect={async () => {
                await logout();
                router.replace('/login');
              }}
            >
              <LogOut className="h-4 w-4" /> Sign out
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>

      <CreateWorkspaceDialog open={newWorkspace} onOpenChange={setNewWorkspace} />
      {workspaceId && <CreateProjectDialog workspaceId={workspaceId} open={newProject} onOpenChange={setNewProject} />}
    </aside>
  );
}

