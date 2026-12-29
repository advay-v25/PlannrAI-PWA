import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/**
 * PlannrAI's logo: a round purple core with a star, a small plus and a small circle. It is as large as the box it is
 * in, and its glow goes past that. No image and no filter, so it is there in the first HTML and can be moved cheaply.
 * `data-logo` is how the logo that travels between the pages finds the one it takes over from.
 */
export const LogoCore = ({ className, style }: { className?: string; style?: CSSProperties }) => (
    <div aria-hidden="true" data-logo className={cn('logo-core w-full h-full', className)} style={style}>
        <div className="logo-halo" />
        <div className="logo-orb" />
        <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
            <path d="M20 3v4M22 5h-4" />
            <circle cx="4" cy="20" r="1.7" />
        </svg>
    </div>
);
