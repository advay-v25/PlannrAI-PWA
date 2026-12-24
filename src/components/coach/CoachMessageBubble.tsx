'use client';

import { useCoachName } from '@/hooks/use-coach-name';
import { coachInitial } from '@/lib/coach/coach-name';
import { cn } from '@/lib/utils';

/** **bold**, *italic* and `code`. Older replies still have them. */
function renderInline(text: string): React.ReactNode[] {
    return text.split(/(\*\*.+?\*\*|\*[^*\n]+?\*|`.+?`)/g).map((part, i) => {
        if (/^\*\*.+\*\*$/.test(part)) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
        if (/^\*.+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
        if (/^`.+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
        return part;
    });
}

export function DonnaAvatar() {
    const coachName = useCoachName();
    return (
        <div aria-hidden="true" className="w-7 h-7 shrink-0 rounded-full border border-[var(--bubble-line)] bg-[var(--bubble-them)] flex items-center justify-center text-[13px] font-semibold text-[var(--text-secondary)]">
            {coachInitial(coachName)}
        </div>
    );
}

/** Keeps Donna's messages in line whether or not the avatar is beside them. */
export function DonnaRow({ avatar, children }: { avatar?: boolean; children: React.ReactNode }) {
    return (
        <div className="flex items-end gap-2">
            {avatar ? <DonnaAvatar /> : <div className="w-7 shrink-0" />}
            <div className="flex-1 min-w-0">{children}</div>
        </div>
    );
}

interface CoachMessageBubbleProps {
    from: 'user' | 'assistant';
    /** The last bubble of a group has the tighter corner. */
    last: boolean;
    children: React.ReactNode;
}

export function CoachMessageBubble({ from, last, children }: CoachMessageBubbleProps) {
    const isUser = from === 'user';
    const coachName = useCoachName();
    return (
        <div className={cn('flex coach-fade', isUser && 'justify-end')}>
            <div
                className={cn(
                    'max-w-[85%] md:max-w-[75%] border px-3.5 py-[9px] rounded-[18px] text-[15px] leading-[1.45] whitespace-pre-line [overflow-wrap:anywhere]',
                    isUser
                        ? 'chat-bubble-me border-[var(--bubble-me-line)] bg-[var(--bubble-me)] text-[var(--bubble-me-text)]'
                        : 'border-[var(--bubble-line)] bg-[var(--bubble-them)] text-[var(--bubble-them-text)]',
                    last && (isUser ? 'rounded-br-[5px]' : 'rounded-bl-[5px]'),
                )}
            >
                <span className="sr-only">{isUser ? 'You: ' : `${coachName}: `}</span>
                {!isUser && typeof children === 'string' ? renderInline(children.replace(/^\s*[-*]\s+/gm, '• ')) : children}
            </div>
        </div>
    );
}

export function TypingBubble({ slow }: { slow: boolean }) {
    return (
        <>
            <DonnaRow avatar>
                <div className="coach-fade w-fit rounded-[18px] rounded-bl-[5px] border border-[var(--bubble-line)] bg-[var(--bubble-them)] px-3.5 h-10 flex items-center gap-1" aria-hidden="true">
                    {[0, 1, 2].map(i => (
                        <span key={i} className="coach-dot w-[7px] h-[7px] rounded-full bg-[var(--text-tertiary)]" style={{ animationDelay: `${i * 200}ms` }} />
                    ))}
                </div>
            </DonnaRow>
            {slow && <p className="chat-note mt-1 ml-9">Still looking…</p>}
        </>
    );
}
