import { cn } from '@/lib/utils';

export function PageHeader({ children, className }: { children: React.ReactNode; className?: string }) {
  return <header className={cn('flex h-12 shrink-0 items-center gap-3 border-b pl-12 pr-4 md:px-6', className)}>{children}</header>;
}
