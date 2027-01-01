import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/**
 * PlannrAI's logo: a P of three purple blocks and a blue one, 286 by 330. It stands on whatever is behind it, and its
 * colours are those of the mode (`--mark` and `--mark-block` in globals.css). `label` where nothing beside it says the name.
 */
export const LogoMark = ({ className, label }: { className?: string; label?: string }) => (
    <svg viewBox="0 0 286 330" className={cn('logo-mark', className)} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
        <g className="logo-mark-main">
            <rect width="108" height="330" rx="36" />
            <rect x="122" width="112" height="80" rx="30" />
            <rect x="122" y="160" width="112" height="80" rx="30" />
        </g>
        <rect className="logo-mark-block" x="186" y="48" width="100" height="144" rx="36" />
    </svg>
);

/** The dark ball of the front page, without the mark on it. */
const Ball = () => (
    <div className="logo-ball">
        <div className="logo-ball-glow" />
        <svg viewBox="0 0 248 248"><circle cx="124" cy="124" r="123" fill="none" stroke="#c4b0ff" strokeOpacity=".5" strokeWidth="3" /></svg>
    </div>
);

/**
 * The logo with its light, in the middle of a box. No image and no filter, so it is there in the first HTML and can be
 * moved cheaply. `ball` is the one of the front page, which is dark in every mode. `both` is for the logo that travels
 * between the pages: it has the ball too, but shows it only while it takes over from there (`src/lib/logo-journey.ts`).
 * `data-logo` is how it finds the one it takes over from.
 */
export const LogoCore = ({ className, style, kind = 'plain' }: { className?: string; style?: CSSProperties; kind?: 'plain' | 'ball' | 'both' }) => (
    <div aria-hidden="true" data-logo className={cn('logo-core w-full h-full', kind === 'ball' && 'is-ball', className)} style={style}>
        {kind !== 'ball' && <div className="logo-halo" />}
        {kind !== 'plain' && <Ball />}
        <LogoMark />
    </div>
);
