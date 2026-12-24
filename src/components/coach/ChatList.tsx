'use client';

import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { chatDay } from '@/lib/coach/wording';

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
    onOpen: (chat: PastChat) => void;
    onDelete: (id: string) => void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]';
const cut = (text: string) => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text);

export function ChatList({ chats, today, openId, loading, onOpen, onDelete }: ChatListProps) {
    if (!loading && chats.length === 0) {
        return <p className="px-4 py-3 text-[13px] text-[var(--text-tertiary)]">No chats yet.</p>;
    }
    return (
        <ul className="px-2 pb-4 space-y-0.5">
            {chats.map(chat => {
                const name = chatDay(chat.day || new Date(chat.last_message_at).toLocaleDateString('en-CA'), today);
                const about = cut((chat.day ? chat.first_message : chat.primary_topic || chat.first_message) || '');
                return (
                    <li
                        key={chat.id}
                        className={cn('group flex items-center rounded-xl', chat.id === openId ? 'bg-[var(--glass-bg-active)]' : 'hover:bg-[var(--glass-bg-hover)]')}
                    >
                        <button
                            onClick={() => onOpen(chat)}
                            aria-current={chat.id === openId ? 'true' : undefined}
                            className={cn('flex-1 min-w-0 text-left pl-3 py-2 rounded-xl', FOCUS)}
                        >
                            <span className="block text-sm font-medium text-[var(--text-primary)]">{name}</span>
                            <span className="block truncate text-xs text-[var(--text-tertiary)]">{about}</span>
                        </button>
                        <button
                            onClick={() => onDelete(chat.id)}
                            aria-label={`Delete chat: ${name}`}
                            className={cn('shrink-0 w-9 h-9 flex items-center justify-center rounded-xl text-[var(--text-tertiary)] hover:text-[var(--color-error)] md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100', FOCUS)}
                        >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
