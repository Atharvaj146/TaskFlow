import { cn, initials } from '@/lib/utils';
import { LABEL_DOT, PRIORITY_META, STATUS_META } from '@/lib/constants';
import type { Label, Priority, TaskStatus, UserSummary } from '@/lib/types';

const AVATAR_TINTS = [
  'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  'bg-pink-500/15 text-pink-700 dark:text-pink-300',
  'bg-teal-500/15 text-teal-700 dark:text-teal-300',
];

function tint(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}

export function Avatar({ user, size = 20, className }: { user: UserSummary | null | undefined; size?: number; className?: string }) {
  const style = { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.42)) };
  if (!user) {
    return (
      <span
        style={style}
        className={cn('inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/40', className)}
        aria-label="Unassigned"
      />
    );
  }
  if (user.avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={user.avatarUrl} alt={user.name} style={style} className={cn('shrink-0 rounded-full object-cover', className)} />;
  }
  return (
    <span
      style={style}
      title={user.name}
      className={cn('inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold', tint(user.id), className)}
    >
      {initials(user.name)}
    </span>
  );
}

export function StatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  // Circle that fills as work progresses: empty → half → three-quarters → check.
  const common = 'h-3.5 w-3.5 shrink-0';
  if (status === 'DONE')
    return (
      <svg viewBox="0 0 14 14" className={cn(common, 'text-emerald-500', className)} aria-label="Done">
        <circle cx="7" cy="7" r="6" fill="currentColor" />
        <path d="M4.2 7.2l1.9 1.9 3.7-3.8" stroke="white" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  const fraction = status === 'TODO' ? 0 : status === 'IN_PROGRESS' ? 0.5 : 0.75;
  const color = status === 'TODO' ? 'text-muted-foreground' : status === 'IN_PROGRESS' ? 'text-amber-500' : 'text-indigo-500';
  const r = 3;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 14 14" className={cn(common, color, className)} aria-label={STATUS_META[status].label}>
      <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={status === 'TODO' ? '2 1.6' : undefined} />
      {fraction > 0 && (
        <circle
          cx="7"
          cy="7"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={r * 2}
          strokeDasharray={`${c * fraction} ${c}`}
          transform="rotate(-90 7 7)"
        />
      )}
    </svg>
  );
}

export function PriorityIcon({ priority, className }: { priority: Priority; className?: string }) {
  const meta = PRIORITY_META[priority];
  if (priority === 'URGENT')
    return (
      <svg viewBox="0 0 14 14" className={cn('h-3.5 w-3.5 shrink-0', meta.className, className)} aria-label="Urgent priority">
        <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
        <rect x="6.25" y="3.5" width="1.5" height="4.5" rx="0.75" fill="white" />
        <circle cx="7" cy="10" r="0.9" fill="white" />
      </svg>
    );
  return (
    <svg viewBox="0 0 14 14" className={cn('h-3.5 w-3.5 shrink-0', meta.className, className)} aria-label={`${meta.label} priority`}>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={2 + i * 3.6}
          y={9 - i * 3}
          width="2.4"
          height={3 + i * 3}
          rx="0.6"
          fill="currentColor"
          opacity={i < meta.bars ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

export function LabelPill({ label, className }: { label: Pick<Label, 'name' | 'color'>; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 rounded-full border px-2 text-2xs font-medium text-muted-foreground', className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', LABEL_DOT[label.color])} />
      {label.name}
    </span>
  );
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd className={cn('inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border bg-muted px-1 font-sans text-2xs text-muted-foreground', className)}>
      {children}
    </kbd>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} />;
}

export function Badge({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 items-center rounded-sm bg-muted px-1.5 text-2xs font-medium text-muted-foreground', className)}>{children}</span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-16 text-center', className)}>
      {icon && <div className="mb-3 text-muted-foreground/60">{icon}</div>}
      <h3 className="text-sm font-medium">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-5 w-5', className)} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="6" className="fill-foreground" />
      <rect x="6.5" y="7" width="3" height="10" rx="1.5" className="fill-background" />
      <rect x="10.5" y="7" width="3" height="7" rx="1.5" className="fill-background" opacity="0.75" />
      <rect x="14.5" y="7" width="3" height="4" rx="1.5" className="fill-background" opacity="0.5" />
    </svg>
  );
}

export function GithubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={cn('h-4 w-4', className)} aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
