'use client';

import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { AtSign, Bell, CheckCheck, MessageSquare, Megaphone, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { qk, useNotifications } from '@/lib/queries';
import type { Notification } from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';
import { Avatar } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';

const ICON = { MENTION: AtSign, ASSIGNED: UserPlus, COMMENT: MessageSquare, FEEDBACK: Megaphone };

function text(n: Notification) {
  const who = n.actor?.name ?? 'Someone';
  const key = n.data?.taskKey ?? 'a task';
  switch (n.type) {
    case 'MENTION':
      return (
        <>
          <b className="font-medium">{who}</b> mentioned you on <span className="font-mono text-xs">{key}</span>
        </>
      );
    case 'ASSIGNED':
      return (
        <>
          <b className="font-medium">{who}</b> assigned you <span className="font-mono text-xs">{key}</span>
        </>
      );
    case 'COMMENT':
      return (
        <>
          <b className="font-medium">{who}</b> commented on <span className="font-mono text-xs">{key}</span>
        </>
      );
    case 'FEEDBACK':
      return (
        <>
          New feedback on <b className="font-medium">{n.data?.projectName ?? 'your roadmap'}</b>
        </>
      );
  }
}

function href(n: Notification) {
  const projectId = n.data?.projectId;
  if (!projectId) return `/w/${n.workspaceId}`;
  if (n.type === 'FEEDBACK') return `/w/${n.workspaceId}/p/${projectId}/settings#feedback`;
  return `/w/${n.workspaceId}/p/${projectId}${n.taskId ? `?task=${n.taskId}` : ''}`;
}

export function NotificationsButton({ collapsed }: { collapsed?: boolean }) {
  const qc = useQueryClient();
  const { data } = useNotifications();
  const unread = data?.unreadCount ?? 0;

  const markRead = async (ids?: string[]) => {
    await api('/notifications/read', { method: 'POST', body: ids ? { ids } : {} });
    qc.setQueryData<typeof data>(qk.notifications, (prev) =>
      prev
        ? {
            unreadCount: ids ? Math.max(0, prev.unreadCount - ids.length) : 0,
            notifications: prev.notifications.map((n) => (!ids || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
          }
        : prev
    );
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className={cn(
            'group flex h-7 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground',
            collapsed && 'justify-center'
          )}
        >
          <Bell className="h-4 w-4" />
          {!collapsed && <span className="flex-1 text-left">Inbox</span>}
          {unread > 0 && (
            <span className="tabular min-w-[18px] rounded-full bg-accent px-1.5 text-center text-2xs font-semibold leading-[18px] text-accent-foreground">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[360px]">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-medium">Inbox</span>
          {unread > 0 && (
            <Button size="xs" variant="ghost" onClick={() => markRead()}>
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </Button>
          )}
        </div>
        <div className="scrollbar-thin max-h-[420px] overflow-y-auto p-1">
          {!data?.notifications.length ? (
            <p className="px-3 py-10 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
          ) : (
            data.notifications.map((n) => {
              const Icon = ICON[n.type];
              return (
                <Link
                  key={n.id}
                  href={href(n)}
                  onClick={() => !n.readAt && void markRead([n.id])}
                  className="flex gap-3 rounded-md px-2.5 py-2 hover:bg-muted"
                >
                  <div className="relative mt-0.5">
                    {n.actor ? <Avatar user={n.actor} size={24} /> : <Icon className="m-1 h-4 w-4 text-muted-foreground" />}
                    {!n.readAt && <span className="absolute -left-1.5 top-2 h-1.5 w-1.5 rounded-full bg-accent" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug">{text(n)}</p>
                    {(n.data?.excerpt || n.data?.taskTitle) && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{n.data.excerpt ?? n.data.taskTitle}</p>
                    )}
                    <p className="mt-0.5 text-2xs text-muted-foreground">{timeAgo(n.createdAt)}</p>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
