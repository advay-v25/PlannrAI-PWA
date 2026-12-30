'use client';

import { format } from 'date-fns';
import { HomeLayout } from '@/components/home/home-layout';
import { SkeletonCard, SkeletonLine } from '@/components/ui/skeleton';
import { useMounted } from '@/hooks/use-mounted';

/** Home before its data is there, when it is opened from the menu. */
export function HomeOutline() {
    // The server made this earlier, perhaps on another day
    const isHere = useMounted();
    return (
        <HomeLayout
            header={
                <div className="skeleton-keep">
                    <h1 className="text-4xl max-md:leading-7 font-bold text-[var(--text-primary)] tracking-tight">Today</h1>
                    <p className="text-sm max-md:text-xs text-[var(--text-tertiary)] font-mono max-md:font-sans mt-1 max-md:mt-0">
                        {isHere ? format(new Date(), 'EEEE, MMMM do') : '\u00a0'}
                    </p>
                </div>
            }
            commandCenter={
                <SkeletonCard className="p-4 md:p-8 space-y-4 md:space-y-6">
                    <SkeletonLine className="w-52 md:w-64 h-7" />
                    <SkeletonLine className="w-64 md:w-80 max-w-full" />
                    <div className="flex gap-4"><SkeletonLine className="flex-1 md:flex-none md:w-40 h-12 rounded-xl" /><SkeletonLine className="flex-1 md:flex-none md:w-40 h-12 rounded-xl" /></div>
                </SkeletonCard>
            }
            energyCheckin={<SkeletonCard className="h-20 md:h-24" />}
            dashboardCards={<div className="grid md:grid-cols-3 gap-2.5 md:gap-4">{[0, 1, 2].map(i => <SkeletonCard key={i} className="h-24 md:h-40" />)}</div>}
            timeline={<SkeletonCard className="h-64" />}
            insights={null}
        />
    );
}
