'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import Link, { useLinkStatus } from 'next/link';

export interface ChosenPage {
    /** The page that is marked: the one just clicked, or else the one that is open. */
    marked: string | null;
    choose: (href: string) => void;
    /** Loading it is over, whether it came or not. */
    settle: (href: string) => void;
}

/** A click counts at once, and not only when the new page is there. If that never comes it is forgotten. */
export function useChosenPage(pathname: string | null): ChosenPage {
    const [chosen, setChosen] = useState<{ href: string; from: string | null } | null>(null);
    if (chosen && chosen.from !== pathname) setChosen(null);
    return {
        marked: chosen?.from === pathname ? chosen.href : pathname,
        choose: href => setChosen({ href, from: pathname }),
        settle: href => setChosen(old => (old?.href === href ? null : old)),
    };
}

function Settled({ onSettled }: { onSettled: () => void }) {
    const { pending } = useLinkStatus();
    const wasPending = useRef(false);
    const callback = useRef(onSettled);
    useEffect(() => { callback.current = onSettled; });
    useEffect(() => {
        if (wasPending.current && !pending) callback.current();
        wasPending.current = pending;
    }, [pending]);
    return null;
}

/** A link of the menu. One opened in a new tab chooses nothing here. */
export function MenuLink({ page, children, href, ...props }: Omit<ComponentProps<typeof Link>, 'href' | 'onNavigate'> & { page: ChosenPage; href: string }) {
    return (
        <Link href={href} onNavigate={() => page.choose(href)} {...props}>
            {children}
            <Settled onSettled={() => page.settle(href)} />
        </Link>
    );
}
