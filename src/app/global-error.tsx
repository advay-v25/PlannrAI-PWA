'use client';

import { useEffect, type CSSProperties } from 'react';
import type { PageError } from '@/components/brand/broken-page';

const ACTION: CSSProperties = { minHeight: 44, padding: '0 20px', borderRadius: 22, border: '1px solid #ffffff33', font: '600 15px system-ui, sans-serif', color: '#fff', background: 'none', display: 'inline-flex', alignItems: 'center', textDecoration: 'none', cursor: 'pointer' };

/** The layout around everything broke. This has nothing of the app in it, not even its styles, so that it cannot break as well. */
export default function GlobalError({ error, unstable_retry }: PageError) {
    useEffect(() => { console.error('[App] It broke:', error); }, [error]);

    return (
        <html lang="en">
            <body style={{ margin: 0, minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 28, padding: 24, boxSizing: 'border-box', background: '#050508', color: '#fff', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
                <title>PlannrAI</title>
                <div aria-hidden="true" style={{ width: 80, height: 80, borderRadius: '50%', background: 'radial-gradient(circle at 40% 38%, #7c3aed, #4c1d95 52%, #2e1065)', boxShadow: '0 0 60px #7c3aed88', display: 'grid', placeItems: 'center' }}>
                    <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round">
                        <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
                    </svg>
                </div>
                <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>Something went wrong.</h1>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
                    <button type="button" onClick={() => unstable_retry()} style={{ ...ACTION, background: '#7c3aed' }}>Try again</button>
                    <a href="/app" style={ACTION}>Go to Home</a>
                </div>
            </body>
        </html>
    );
}
