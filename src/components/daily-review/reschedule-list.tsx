import { Check } from 'lucide-react';
import { PriorityBlocks, pillarColorOf } from '@/components/goals/priority-blocks';
import type { MissedRow } from '@/lib/daily-review/day';
import { cn } from '@/lib/utils';

export type Choice = 'yes' | 'no';

const IMPORTANCE = { high: 'High', medium: 'Medium', low: 'Low' };

interface Props {
    rows: MissedRow[];
    choices: Record<string, Choice>;
    /** Rows that could not be marked done. */
    failed: string[];
    onChoose: (id: string, choice: Choice) => void;
    onDidThis: (row: MissedRow) => void;
}

/** The blocks that did not happen, each with a yes or no. Unanswered counts as no. */
export function RescheduleList({ rows, choices, failed, onChoose, onDidThis }: Props) {
    return (
        <ul className="divide-y divide-[var(--glass-border)]">
            {rows.map(row => (
                <li key={row.id} className="py-4 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0 flex items-center gap-3">
                        {/* Kept free for a row without a goal, so that the names are in one line. The word is in the text. */}
                        <span className="w-1 shrink-0 inline-flex">
                            {row.importance && <PriorityBlocks importance={row.importance} color={pillarColorOf(row.pillar)} size="row" />}
                        </span>
                        <div className="min-w-0">
                            <p className="font-medium text-[var(--text-primary)] break-words">{row.title}</p>
                            <p className="text-sm text-[var(--text-secondary)] tabular-nums">
                                {row.importance ? IMPORTANCE[row.importance] : 'No goal'} · {row.start} – {row.end}
                            </p>
                            {failed.includes(row.id) && (
                                <p role="alert" className="text-sm text-red-700 dark:text-red-400">Not saved. Try again.</p>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <button
                            type="button"
                            onClick={() => onDidThis(row)}
                            aria-label={`I did this: ${row.title}`}
                            className="h-11 px-3 -ml-3 sm:ml-0 rounded-lg text-sm font-medium text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
                        >
                            I did this
                        </button>
                        <fieldset className="flex gap-2">
                            <legend className="sr-only">{row.title}</legend>
                            {(['yes', 'no'] as const).map(choice => {
                                const isOn = choices[row.id] === choice;
                                return (
                                    <label
                                        key={choice}
                                        className={cn(
                                            'relative h-11 w-20 flex items-center justify-center gap-1.5 rounded-xl border text-sm cursor-pointer select-none transition-colors',
                                            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-primary)]',
                                            isOn
                                                ? 'font-bold border-[var(--color-primary)] bg-[var(--color-primary)]/15 text-[var(--text-primary)]'
                                                : 'font-medium border-[var(--glass-border-hover)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)]',
                                        )}
                                    >
                                        <input
                                            type="radio"
                                            name={`reschedule-${row.id}`}
                                            value={choice}
                                            checked={isOn}
                                            onChange={() => onChoose(row.id, choice)}
                                            className="absolute inset-0 opacity-0 cursor-pointer"
                                        />
                                        {isOn && <Check aria-hidden className="w-4 h-4" />}
                                        {choice === 'yes' ? 'Yes' : 'No'}
                                    </label>
                                );
                            })}
                        </fieldset>
                    </div>
                </li>
            ))}
        </ul>
    );
}
