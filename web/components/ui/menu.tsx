'use client';

import * as M from '@radix-ui/react-dropdown-menu';
import * as P from '@radix-ui/react-popover';
import * as T from '@radix-ui/react-tooltip';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

const surface = 'z-50 min-w-[180px] rounded-md border bg-card p-1 text-sm shadow-pop data-[state=open]:animate-scale-in';

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;
export const MenuSeparator = () => <M.Separator className="-mx-1 my-1 h-px bg-border" />;
export const MenuLabel = ({ children }: { children: React.ReactNode }) => (
  <M.Label className="px-2 py-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">{children}</M.Label>
);

export function MenuContent({
  children,
  align = 'start',
  className,
  sideOffset = 4,
}: {
  children: React.ReactNode;
  align?: 'start' | 'end' | 'center';
  className?: string;
  sideOffset?: number;
}) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={sideOffset} className={cn(surface, className)}>
        {children}
      </M.Content>
    </M.Portal>
  );
}

export function MenuItem({
  children,
  onSelect,
  danger,
  checked,
  shortcut,
  disabled,
}: {
  children: React.ReactNode;
  onSelect?: (e: Event) => void;
  danger?: boolean;
  checked?: boolean;
  shortcut?: string;
  disabled?: boolean;
}) {
  return (
    <M.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-muted data-[disabled]:opacity-50',
        danger && 'text-danger data-[highlighted]:bg-danger/10'
      )}
    >
      {children}
      {(checked !== undefined || shortcut) && (
        <span className="ml-auto flex items-center pl-3 text-xs text-muted-foreground">
          {shortcut}
          {checked && <Check className="h-3.5 w-3.5 text-foreground" />}
        </span>
      )}
    </M.Item>
  );
}

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverClose = P.Close;

export function PopoverContent({
  children,
  align = 'start',
  className,
}: {
  children: React.ReactNode;
  align?: 'start' | 'end' | 'center';
  className?: string;
}) {
  return (
    <P.Portal>
      <P.Content align={align} sideOffset={4} className={cn(surface, 'p-0', className)}>
        {children}
      </P.Content>
    </P.Portal>
  );
}

export const TooltipProvider = T.Provider;

export function Tooltip({ content, children, side = 'top' }: { content: React.ReactNode; children: React.ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          className="z-50 rounded-sm bg-primary px-2 py-1 text-xs text-primary-foreground shadow-pop data-[state=delayed-open]:animate-fade-in"
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
