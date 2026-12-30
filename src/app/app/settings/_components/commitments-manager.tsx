'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, Plus, Trash2, Edit3, Clock, X, Check } from 'lucide-react';
import { freshAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { toast } from 'sonner';
import { LoadProblem } from '@/components/ui/handoff';
import { dispatchAppEvent } from '@/lib/events';
import { TravelTimeSelect, mirrorTravel } from '@/components/commitments/travel-time-select';
import { formatTravelOption, normalizeTravelMins, travelWarning } from '@/lib/calendar/travel';

interface Commitment {
    id: string;
    title: string;
    start_time: string;
    end_time: string;
    days_of_week: number[] | null;
    is_active: boolean | null;
    travel_time_before?: number;
    travel_time_after?: number;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NUM_MAP: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 };

/** Loaded with the rest of the page, which then arrives in one piece. Null until they are there. */
export function useCommitments() {
    const [commitments, setCommitments] = useState<Commitment[] | null>(() => (freshAhead('settings') && freshAhead('calendar')?.commitments.filter(c => c.is_active)) || null);
    const [hasFailed, setHasFailed] = useState(false);

    const loadCommitments = async () => {
        try {
            const data = await apiClient.schedule.getCommitments();
            setCommitments(data.commitments?.filter(c => c.is_active) || []);
            setHasFailed(false);
        } catch (error) {
            console.error('Failed to load commitments:', error);
            setHasFailed(true);
        }
    };
    useEffect(() => { loadCommitments(); }, []);

    return { commitments, hasFailed, loadCommitments };
}

/** Nobody sees these: only their shape. */
export const STAND_IN_COMMITMENTS: Commitment[] = ['College', 'Dinner'].map(title => ({
    id: title, title, start_time: '09:00', end_time: '11:30', days_of_week: [1, 2, 3], is_active: true,
}));

export default function CommitmentsManager({ commitments, hasFailed, loadCommitments }: Omit<ReturnType<typeof useCommitments>, 'commitments'> & { commitments: Commitment[] }) {
    const [isAdding, setIsAdding] = useState(false);
    const [editId, setEditId] = useState<string | null>(null);

    // Form
    const [title, setTitle] = useState('');
    const [startTime, setStartTime] = useState('09:00');
    const [endTime, setEndTime] = useState('17:00');
    const [days, setDays] = useState<string[]>([]);
    // Travel back mirrors travel time until the user edits it directly.
    const [travel, setTravel] = useState({ before: 0, after: 0, afterTouched: false });

    const resetForm = () => {
        setTitle(''); setStartTime('09:00'); setEndTime('17:00'); setDays([]);
        setTravel({ before: 0, after: 0, afterTouched: false });
        setIsAdding(false); setEditId(null);
    };

    const toggleDay = (day: string) => {
        setDays(prev => prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]);
    };

    const handleSave = async () => {
        if (!title.trim() || days.length === 0) {
            toast.error('Enter a title and select days');
            return;
        }
        try {
            if (editId) {
                await apiClient.schedule.updateCommitment({
                    id: editId,
                    title: title.trim(),
                    start_time: startTime,
                    end_time: endTime,
                    days_of_week: days.map(d => DAY_NUM_MAP[d]),
                    travel_time_before: travel.before,
                    travel_time_after: travel.after,
                    is_active: true
                });
                toast.success('Commitment updated');
            } else {
                await apiClient.schedule.createCommitment({
                    title: title.trim(),
                    start_time: startTime,
                    end_time: endTime,
                    days_of_week: days.map(d => DAY_NUM_MAP[d]),
                    travel_time_before: travel.before,
                    travel_time_after: travel.after,
                });
                toast.success('Commitment added');
            }
        } catch (err: any) {
            toast.error(err.message || 'Failed to save commitment');
            return;
        }

        resetForm();
        loadCommitments();
        if (typeof window !== 'undefined') dispatchAppEvent({ type: 'calendar-refresh' });
    };

    const handleDelete = async (id: string) => {
        try {
            await apiClient.schedule.updateCommitment({ id, is_active: false });
        } catch (error: any) {
            toast.error(error.message || 'Failed to remove commitment');
            return;
        }
        const refresh = () => {
            loadCommitments();
            dispatchAppEvent({ type: 'calendar-refresh' });
        };
        refresh();
        // It was only switched off, so on again is all of it
        toast.success('Commitment removed', {
            duration: 8000,
            action: {
                label: 'Undo',
                onClick: () => void apiClient.schedule.updateCommitment({ id, is_active: true })
                    .then(refresh, () => toast.error('Could not put the commitment back')),
            },
        });
    };

    const startEdit = (c: any) => {
        setEditId(c.id);
        setTitle(c.title);
        setStartTime(c.start_time?.slice(0, 5));
        setEndTime(c.end_time?.slice(0, 5));
        const before = normalizeTravelMins(c.travel_time_before);
        const after = normalizeTravelMins(c.travel_time_after);
        // Differing saved values mean "back" was chosen independently.
        setTravel({ before, after, afterTouched: before !== after });
        setDays((c.days_of_week || []).map((d: number) => {
            const entry = Object.entries(DAY_NUM_MAP).find(([, v]) => v === d);
            return entry ? entry[0] : '';
        }).filter(Boolean));
        setIsAdding(true);
    };

    if (hasFailed && commitments.length === 0) return <LoadProblem text="Couldn't load your commitments." onRetry={loadCommitments} className="my-0" />;

    return (
        <div className="space-y-6 max-md:space-y-2.5">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">Commitments</h2>
                    <p className="text-sm text-[var(--text-tertiary)] mt-1 max-md:mt-0 max-md:text-xs">Locked blocks that AI cannot move</p>
                </div>
                {!isAdding && (
                    <button
                        onClick={() => setIsAdding(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 max-md:shrink-0 max-md:h-9 rounded-lg text-xs font-bold
                            bg-[var(--color-primary)]/10 border border-[var(--color-primary)]/20 text-[var(--color-primary)]
                            hover:bg-[var(--color-primary)]/20 transition-all"
                    >
                        <Plus className="w-3 h-3" /> Add New
                    </button>
                )}
            </div>

            {/* Add / Edit Form */}
            <AnimatePresence>
                {isAdding && (
                    <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 space-y-4 max-md:p-3.5 max-md:space-y-3"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[var(--text-primary)]">{editId ? 'Edit' : 'New'} Commitment</h3>
                            <button aria-label="Close" onClick={resetForm} className="text-[var(--text-tertiary)] dark:text-zinc-500 hover:text-[var(--text-primary)] dark:hover:text-white transition-colors">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <input
                            value={title}
                            onChange={e => setTitle(e.target.value)}
                            placeholder="e.g. Work, Therapy, Team Standup"
                            className="w-full px-3 py-2.5 text-sm bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-xl
                                text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--color-primary)]/30 transition-all"
                        />
                        {/* Reading order: Start → Travel time → End → Travel time back */}
                        <div className="flex gap-3">
                            <div className="flex-1 space-y-3">
                                <div className="space-y-1">
                                    <label htmlFor="cmt-start" className="text-[10px] text-[var(--text-tertiary)] uppercase tracking-wider font-bold">Start</label>
                                    <input id="cmt-start" type="time" value={startTime} onChange={e => setStartTime(e.target.value)}
                                        className="w-full px-3 py-2 text-sm bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-lg text-[var(--text-primary)] outline-none" />
                                </div>
                                <div className="space-y-1">
                                    <label htmlFor="cmt-travel-before" className="text-[10px] text-[var(--text-tertiary)] uppercase tracking-wider font-bold">Travel time</label>
                                    <TravelTimeSelect
                                        id="cmt-travel-before"
                                        value={travel.before}
                                        onChange={m => setTravel(t => mirrorTravel(t, { before: m }))}
                                        className="w-full px-3 py-2 text-sm bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-lg text-[var(--text-primary)] outline-none"
                                    />
                                </div>
                            </div>
                            <div className="flex-1 space-y-3">
                                <div className="space-y-1">
                                    <label htmlFor="cmt-end" className="text-[10px] text-[var(--text-tertiary)] uppercase tracking-wider font-bold">End</label>
                                    <input id="cmt-end" type="time" value={endTime} onChange={e => setEndTime(e.target.value)}
                                        className="w-full px-3 py-2 text-sm bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-lg text-[var(--text-primary)] outline-none" />
                                </div>
                                <div className="space-y-1">
                                    <label htmlFor="cmt-travel-after" className="text-[10px] text-[var(--text-tertiary)] uppercase tracking-wider font-bold">Travel time back</label>
                                    <TravelTimeSelect
                                        id="cmt-travel-after"
                                        value={travel.after}
                                        onChange={m => setTravel(t => mirrorTravel(t, { after: m }))}
                                        className="w-full px-3 py-2 text-sm bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-lg text-[var(--text-primary)] outline-none"
                                    />
                                </div>
                            </div>
                        </div>
                        {(() => {
                            const warning = travelWarning(startTime, endTime, travel.before, travel.after);
                            return warning ? (
                                <p role="alert" className="text-xs text-amber-600 dark:text-amber-400">{warning}</p>
                            ) : null;
                        })()}
                        <div className="space-y-1.5">
                            <label className="text-[10px] text-[var(--text-tertiary)] uppercase tracking-wider font-bold">Days</label>
                            <div className="flex gap-1.5 max-md:gap-1">
                                {DAYS.map(day => (
                                    <button
                                        key={day}
                                        onClick={() => toggleDay(day)}
                                        className={`flex-1 py-2 max-md:h-10 max-md:py-0 rounded-lg text-xs font-bold transition-all ${days.includes(day)
                                                ? 'bg-[var(--color-primary-fill)] text-[var(--text-primary-inverse,white)]'
                                                : 'bg-[var(--color-bg-primary)] border border-[var(--glass-border)] text-[var(--text-tertiary)] hover:bg-[var(--glass-bg-hover)]'
                                            }`}
                                    >
                                        {day}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <button
                            onClick={handleSave}
                            className="w-full py-2.5 rounded-xl text-sm font-bold bg-[var(--color-primary-fill)] text-white
                                hover:brightness-90 dark:hover:brightness-110 transition-all"
                        >
                            <Check className="w-3.5 h-3.5 inline mr-1.5" />
                            {editId ? 'Update' : 'Add'} Commitment
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Commitment List */}
            <div className="space-y-3 max-md:space-y-2">
                {commitments.length === 0 && !isAdding && (
                    <div className="text-center py-12 max-md:py-6 border border-[var(--glass-border)] rounded-2xl bg-[var(--glass-bg)]">
                        <Lock className="w-10 h-10 text-[var(--text-muted)] mx-auto mb-3" />
                        <p className="text-sm text-[var(--text-tertiary)]">No commitments yet</p>
                        <p className="text-xs text-[var(--text-muted)] mt-1">Add blocks that AI should never move</p>
                    </div>
                )}
                {commitments.map(c => (
                    <motion.div
                        key={c.id}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-4 max-md:px-3.5 max-md:py-2.5"
                    >
                        <div className="flex items-start justify-between">
                            <div className="min-w-0 max-md:break-words">
                                <div className="flex items-center gap-2">
                                    <Lock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                                    <h4 className="min-w-0 [overflow-wrap:anywhere] text-sm font-bold text-[var(--text-primary)] uppercase tracking-wide">{c.title}</h4>
                                </div>
                                <div className="mt-1.5 space-y-0.5">
                                    <p className="text-xs text-[var(--text-tertiary)]">
                                        {(c.days_of_week || []).map((d: number) => {
                                            const entry = Object.entries(DAY_NUM_MAP).find(([, v]) => v === d);
                                            return entry ? entry[0] : '';
                                        }).filter(Boolean).join(', ')}
                                    </p>
                                    <p className="text-xs text-[var(--text-tertiary)]">
                                        {c.start_time} - {c.end_time}
                                    </p>
                                    {(normalizeTravelMins(c.travel_time_before) > 0 || normalizeTravelMins(c.travel_time_after) > 0) && (
                                        <p className="text-xs text-[var(--text-muted)]">
                                            Travel: {formatTravelOption(normalizeTravelMins(c.travel_time_before))} there · {formatTravelOption(normalizeTravelMins(c.travel_time_after))} back
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 max-md:gap-0 max-md:-mt-1.5 max-md:-mr-3">
                                <button aria-label={`Edit ${c.title}`}
                                    onClick={() => startEdit(c)}
                                    className="p-1.5 max-md:w-11 max-md:h-9 max-md:flex max-md:items-center max-md:justify-center rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] transition-all"
                                >
                                    <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button aria-label={`Delete ${c.title}`}
                                    onClick={() => handleDelete(c.id)}
                                    className="p-1.5 max-md:w-11 max-md:h-9 max-md:flex max-md:items-center max-md:justify-center rounded-lg text-[var(--text-tertiary)] hover:text-red-400 hover:bg-red-500/10 transition-all"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    </motion.div>
                ))}
            </div>
        </div>
    );
}
