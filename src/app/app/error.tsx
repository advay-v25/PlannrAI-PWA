'use client';

import { BrokenPage, type PageError } from '@/components/brand/broken-page';

/** Inside the layout of the app, so the menu stays. */
export default function AppError(props: PageError) {
    return <BrokenPage {...props} className="h-full min-h-80" />;
}
