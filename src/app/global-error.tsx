'use client';

import { useEffect, useState } from 'react';
import type { PageError } from '@/components/brand/broken-page';
import { isWorthAnother, noteError, PLAIN, PLAIN_LOOK, PLAIN_MESSAGE, plainLogo, startPageOver } from '@/lib/broken-load';

/**
 * The layout around everything broke, and its styles are gone with it. Once, it loads the page anew by itself, with the
 * logo in the middle, where it was on the way in.
 */
export default function GlobalError({ error }: PageError) {
    const [isTrying, setIsTrying] = useState(() => isWorthAnother(error));
    // The layout is gone, and with it the class that says whether it is dark
    const [look] = useState(() => PLAIN_LOOK[typeof document !== 'undefined' && !document.documentElement.classList.contains('dark') ? 'light' : 'dark']);
    useEffect(() => {
        noteError(error);
        if (isTrying && !startPageOver()) setIsTrying(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [error]);

    const style = Object.fromEntries(`${PLAIN};${look}`.split(';').map(rule => rule.split(':')).map(([name, value]) => [name.startsWith('--') ? name : name.replace(/-./g, m => m[1].toUpperCase()), value]));
    if (isTrying) Object.assign(style, { padding: 0 });
    return (
        <html lang="en">
            <body style={{ margin: 0 }}>
                <title>PlannrAI</title>
                <div style={style} dangerouslySetInnerHTML={{ __html: isTrying ? plainLogo('clamp(84px, (100vw - 767px) * 999, 140px)') : PLAIN_MESSAGE }} />
            </body>
        </html>
    );
}
