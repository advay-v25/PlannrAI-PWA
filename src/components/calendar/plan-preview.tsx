'use client';

import { useEffect, useRef } from 'react';
import { format, parseISO } from 'date-fns';

export interface PreviewBlock { date: string; start_time: string; end_time: string; title?: string; block_type?: string; status?: string | null }
interface WithOps { patch?: { delta?: boolean; ops?: any[] } }

/** The new blocks of an option. */
export const newBlocksOf = (option: WithOps | null | undefined): PreviewBlock[] =>
    (option?.patch?.ops || []).filter((o: any) => o.op === 'create_event' || o.op === 'create').map((o: any) => o.payload || o.event || {});

const at = (time: string) => time.slice(0, 5);

/** The days as they will be: what stays, and what is new. The nights go without saying. */
export function PlanPreview({ stays, added }: { stays: PreviewBlock[]; added: PreviewBlock[] }) {
    const list = useRef<HTMLDivElement>(null);
    const firstNew = added.map(b => b.date).sort()[0];
    // What is over is above what is planned, and there to scroll back to
    useEffect(() => {
        const box = list.current;
        const day = box?.querySelector<HTMLElement>(`[data-day="${firstNew}"]`);
        if (box && day) box.scrollTop = day.offsetTop - 12; // from the list, which is `relative`; 12 is its padding
    }, [firstNew, added]);

    const all = [...stays.map(b => ({ ...b, isNew: false })), ...added.map(b => ({ ...b, isNew: true }))]
        .filter(b => b.date && b.start_time && b.block_type !== 'sleep')
        .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
    const days = [...new Set(all.map(b => b.date))];
    if (days.length === 0) return null;
    return (
        <div ref={list} tabIndex={0} role="region" aria-label="What it will look like" className="relative max-h-44 overflow-y-auto custom-scrollbar rounded-xl glass-panel p-3 space-y-3">
            {days.map(day => (
                <div key={day} data-day={day}>
                    <p className="text-xs font-semibold text-[var(--text-secondary)] mb-1">{format(parseISO(day), 'EEEE d MMM')}</p>
                    <ul className="space-y-0.5">
                        {all.filter(b => b.date === day).map((b, i) => (
                            <li key={i} className={`flex gap-2 text-xs ${b.isNew ? 'text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)]'}`}>
                                <span className="tabular-nums shrink-0">{at(b.start_time)}–{at(b.end_time)}</span>
                                <span className="truncate flex-1">{b.title}</span>
                                <span className="shrink-0">{b.isNew ? 'new' : 'stays'}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </div>
    );
}
