'use client';

import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { Input } from '@/components/ui/input';
import { settingsSaver } from '@/lib/settings-saver';

const TYPED_FOR = 800;

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
    value: string;
    /** Complete, and a value it may have. */
    isAllowed: (typed: string) => boolean;
    onCommit: (typed: string) => void;
    /** Also a moment after the last key, and not only when the field is left. */
    whileTyping?: boolean;
    /** What is in the field, or null when that is just the value. */
    onTyped?: (typed: string | null) => void;
}

/** A field that is saved when it is done with: left, Enter, or a moment after the last key. */
export function TypedInput({ value, isAllowed, onCommit, whileTyping = false, onTyped, ...props }: Props) {
    const [typed, setTyped] = useState<string | null>(null);
    const now = useRef({ typed, value, isAllowed, onCommit });
    now.current = { typed: now.current.typed, value, isAllowed, onCommit };
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    const type = (next: string | null) => {
        now.current.typed = next;
        setTyped(next);
        onTyped?.(next);
    };
    const commit = () => {
        clearTimeout(timer.current);
        const { typed: last, value: was, isAllowed: may, onCommit: save } = now.current;
        if (last === null || !may(last)) return;
        type(null);
        if (last !== was) save(last);
    };

    const handOver = useRef(commit);
    handOver.current = commit;
    useEffect(() => {
        const forget = settingsSaver.field(() => handOver.current());
        return () => {
            handOver.current();
            forget();
        };
    }, []);

    return (
        <Input
            {...props}
            value={typed ?? value}
            aria-invalid={(typed !== null && !!typed && !isAllowed(typed)) || undefined}
            onChange={e => {
                type(e.target.value);
                clearTimeout(timer.current);
                if (whileTyping) timer.current = setTimeout(commit, TYPED_FOR);
            }}
            onBlur={() => {
                commit();
                // Half a time, or nothing: it is what it was
                if (now.current.typed === '') type(null);
            }}
            onKeyDown={e => { if (e.key === 'Enter') commit(); }}
        />
    );
}
