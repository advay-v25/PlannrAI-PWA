import type { ReactNode } from 'react';
import { glassButtonVariants } from '@/components/ui/glass-button';
import { cn } from '@/lib/utils';
import { LogoCore } from './logo-core';

const LINK = 'min-h-11 px-5 rounded-full font-semibold';
export const mainAction = glassButtonVariants({ variant: 'primary', className: LINK });
export const otherAction = glassButtonVariants({ className: LINK });

/** Instead of a page: the logo, what is wrong, and where to go from here. */
export const PageMessage = ({ title, children, className }: { title: string; children: ReactNode; className?: string }) => (
    <div className={cn('relative flex flex-col items-center justify-center gap-8 overflow-clip p-6 text-center', className)}>
        <div className="w-20 h-20 [--halo:-70%]"><LogoCore /></div>
        <h1 className="relative max-w-sm text-xl font-semibold text-balance text-[var(--text-primary)]">{title}</h1>
        <div className="relative flex flex-wrap justify-center gap-3">{children}</div>
    </div>
);
