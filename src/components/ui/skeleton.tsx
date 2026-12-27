'use client';

import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PartProps {
    className?: string;
    style?: CSSProperties;
}

/** The small parts. Whatever has a real frame is drawn with `Blank` instead, so that both cannot drift apart. */
export const SkeletonLine = ({ className, style }: PartProps) => <div className={cn('skeleton-bar h-3.5 rounded', className)} style={style} />;
export const SkeletonCircle = ({ className, style }: PartProps) => <div className={cn('skeleton-bar h-10 w-10 shrink-0 rounded-full', className)} style={style} />;
export const SkeletonCard = ({ className, style, children }: PartProps & { children?: ReactNode }) => (
    <div className={cn('rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)]', className)} style={style}>{children}</div>
);

/**
 * The real thing, filled with something made up, of which only the shape is seen: its boxes stay, its
 * text becomes bars of the same length, and pictures and colours go. Nobody can use it or hear it.
 */
export const Blank = ({ className, children }: { className?: string; children: ReactNode }) => (
    <div aria-hidden="true" inert className={cn('skeleton-blank', className)}>{children}</div>
);
