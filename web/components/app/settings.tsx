import { cn } from '@/lib/utils';

export function SettingsPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-10 px-4 py-8 md:px-6">{children}</div>
    </div>
  );
}

export function Section({
  id,
  title,
  description,
  children,
  danger,
}: {
  id?: string;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className={cn('text-sm font-semibold', danger && 'text-danger')}>{title}</h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className={cn('mt-4 rounded-lg border bg-card shadow-card', danger && 'border-danger/30')}>{children}</div>
    </section>
  );
}

export function Row({ title, description, children, className }: { title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-3 border-b p-4 last:border-0 sm:flex-row sm:items-center', className)}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-accent' : 'bg-input'
      )}
    >
      <span className={cn('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

export function CopyField({ value, onCopy }: { value: string; onCopy?: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-md border bg-subtle px-2.5 py-1.5">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{value}</code>
      <button
        onClick={() => {
          void navigator.clipboard.writeText(value);
          onCopy?.();
        }}
        className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        Copy
      </button>
    </div>
  );
}
