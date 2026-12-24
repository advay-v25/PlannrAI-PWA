'use client';

import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { chatNames } from '@/lib/coach/wording';

export interface PastChat {
    id: string;
    /** Missing on chats from before there was one per day. */
    day: string | null;
    first_message: string | null;
    primary_topic: string | null;
    last_message_at: string;
}

interface ChatListProps {
    chats: PastChat[];
    today: string;
    openId: string | null;
    loading: boolean;
    /** No theme behind it: only the open chat stands out. */
    plain: boolean;
    onOpen: (chat: PastChat) => void;
    onDelete: (id: string) => void;
}

const cut = (text: string) => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text);

export function ChatList({ chats, today, openId, loading, plain, onOpen, onDelete }: ChatListProps) {
    if (!loading && chats.length === 0) {
        return <div className="px-2 py-2.5"><p className="chat-note"><span className="text-[13px]">No chats yet.</span></p></div>;
    }
    const names = chatNames(chats, today);
    return (
        <ul className={cn('px-2 pb-4', !plain && 'pt-2 space-y-1.5')}>
            {chats.map((chat, i) => {
                const isOpen = chat.id === openId;
                const about = cut((chat.day ? chat.first_message : chat.primary_topic || chat.first_message) || '');
                return (
                    <li
                        key={chat.id}
                        className={cn(
                            'group flex items-center rounded-[14px]',
                            isOpen ? 'border border-[var(--bubble-me-line)] bg-[var(--bubble-me)] text-[var(--bubble-me-text)] [--chat-ring:var(--bubble-me-text)]'
                                : plain ? 'border border-transparent bg-clip-padding hover:bg-[var(--glass-bg-hover)]' : 'chat-surface',
                        )}
                    >
                        <button
                            onClick={() => onOpen(chat)}
                            aria-current={isOpen ? 'true' : undefined}
                            className="chat-focus-inside flex-1 min-w-0 text-left pl-3 py-2 rounded-[13px]"
                        >
                            <span className={cn('block text-sm font-medium', !isOpen && 'text-[var(--text-primary)]')}>{names[i]}</span>
                            <span className={cn('block truncate text-xs', !isOpen && (plain ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-secondary)]'))}>{about}</span>
                        </button>
                        <button
                            onClick={() => onDelete(chat.id)}
                            aria-label={`Delete chat: ${names[i]}`}
                            className={cn(
                                'chat-focus-inside shrink-0 w-9 h-9 flex items-center justify-center rounded-[13px] md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100',
                                !isOpen && 'hover:text-[#b91c1c] dark:hover:text-[#fca5a5]',
                                !isOpen && (plain ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-secondary)]'),
                            )}
                        >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
