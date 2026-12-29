'use client';

import { BrokenPage, type PageError } from '@/components/brand/broken-page';

/** Every page outside the app: the front page, signing in, the first steps. */
export default function RootError(props: PageError) {
    return <BrokenPage {...props} className="min-h-visible bg-[var(--color-bg-primary)]" />;
}
