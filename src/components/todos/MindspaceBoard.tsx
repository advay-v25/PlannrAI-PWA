'use client';

import { useAboveKeyboard } from '@/hooks/use-above-keyboard';
import { useIsPhone } from '@/hooks/use-is-phone';
import { useMounted } from '@/hooks/use-mounted';
import { createPortal } from 'react-dom';
import DOMPurify from 'dompurify';

import { useState, useMemo, useEffect, useRef } from 'react';
import { useTodos, TodoItem } from '@/hooks/use-todos';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Plus, Trash2, CheckCircle2, Circle, Archive, GripHorizontal, CalendarIcon, AlertCircle, Pin, PinOff, MoreVertical, Edit2, ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { Handoff } from '@/components/ui/handoff';
import { Blank } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { format, formatDistanceToNow, startOfWeek, endOfWeek, isWithinInterval, subDays } from 'date-fns';
import { RichTextEditor } from './RichTextEditor';
import { WeeklyStatsBar } from './WeeklyStatsBar';
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, defaultDropAnimationSideEffects, type DragStartEvent, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useDroppable } from '@dnd-kit/core';
import { SLOW_SCROLL } from '@/lib/drag-scroll';
import { inColumnUnder } from '@/lib/note-column';

const DEFAULT_LABELS = {
    teal: 'Notes',
    purple: 'Ideas',
    orange: 'Urgent',
    blue: 'Work',
    pink: 'Personal'
};

const COLOR_CLASSES = {
  teal: 'bg-teal-500/10 border-teal-500/20 text-teal-400',
  purple: 'bg-purple-500/10 border-purple-500/20 text-purple-400',
  orange: 'bg-orange-500/10 border-orange-500/20 text-orange-400',
  blue: 'bg-blue-500/10 border-blue-500/20 text-blue-400',
  pink: 'bg-pink-500/10 border-pink-500/20 text-pink-400'
};

const COLOR_DOT_CLASSES = {
  teal: 'bg-teal-400 text-teal-400',
  purple: 'bg-purple-400 text-purple-400',
  orange: 'bg-orange-400 text-orange-400',
  blue: 'bg-blue-400 text-blue-400',
  pink: 'bg-pink-400 text-pink-400'
};

/** The user's own names for the colours. They are only in the browser. */
function readLabels(): typeof DEFAULT_LABELS {
    let parsed = null;
    try {
        const stored = localStorage.getItem('plannrai_mindspace_labels') || localStorage.getItem('plannrai_color_labels');
        parsed = stored && JSON.parse(stored);
    } catch { }
    if (!parsed) return DEFAULT_LABELS;

    // Clean up old emojis that might be stuck in local storage
    Object.keys(parsed).forEach(key => {
        if (typeof parsed[key] === 'string') {
            parsed[key] = parsed[key].replace('📝', '').replace('💡', '').replace('🔥', '').replace('💼', '').replace('🏠', '').trim();
        }
    });
    // Fix specific user typo as requested
    if (parsed.teal === 'sdalsd') parsed.teal = 'Notes';
    return { ...DEFAULT_LABELS, ...parsed };
}

function useColorLabels() {
    const mounted = useMounted();
    const saved = useMemo(() => (mounted ? readLabels() : DEFAULT_LABELS), [mounted]);
    const [edited, setEdited] = useState<typeof DEFAULT_LABELS | null>(null);
    const labels = edited ?? saved;

    const updateLabel = (color: keyof typeof DEFAULT_LABELS, newLabel: string) => {
        setEdited(prev => {
            const next = { ...(prev ?? saved), [color]: newLabel };
            try { localStorage.setItem('plannrai_mindspace_labels', JSON.stringify(next)); } catch { /* storage is blocked */ }
            return next;
        });
    };
    return { labels, updateLabel };
}

/** Only the browser can clean it. On the server there is no more than the skeleton, which has none. */
const cleanHtml = (html: string) => (DOMPurify.isSupported ? DOMPurify.sanitize(html) : '');

type Todos = Pick<ReturnType<typeof useTodos>, 'todos' | 'addTodo' | 'updateTodo' | 'deleteTodo' | 'reorderTodos'>;

const nothing = async () => {};
/** Nobody sees these: only their shape. */
const STAND_IN: Todos = {
    todos: ([['teal', 4], ['purple', 2], ['orange', 1], ['blue', 2], ['pink', 1]] as const).flatMap(([color, count]) => Array.from({ length: count }, (_, i) => ({
        id: `${color}-${i}`, title: i % 2 ? 'Ask about trains' : 'Repeat chapter 4', description: `[color:${color}] `, is_completed: false, created_at: '2026-01-05T09:00:00Z', order_index: i,
    }))),
    addTodo: nothing, updateTodo: nothing, deleteTodo: nothing, reorderTodos: nothing,
};

export const BoardSkeleton = () => <Blank className="h-full"><Board {...STAND_IN} /></Blank>;

export function MindspaceBoard() {
    const { isLoading, hasFailed, loadTodos, ...todos } = useTodos();
    return (
        <Handoff
            isLoading={isLoading}
            hasFailed={hasFailed}
            onRetry={loadTodos}
            what="your notes"
            className="h-full min-h-0 grid-rows-[minmax(0,1fr)]"
            layerClassName="h-full min-h-0"
            skeleton={<BoardSkeleton />}
        >
            {() => <Board {...todos} />}
        </Handoff>
    );
}

function Board({ todos, addTodo, updateTodo, deleteTodo, reorderTodos }: Todos) {
    const { labels, updateLabel } = useColorLabels();
    
    // Quick Add State
    const [isExpanded, setIsExpanded] = useState(false);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [selectedColor, setSelectedColor] = useState<keyof typeof DEFAULT_LABELS>('teal');
    const [dueDate, setDueDate] = useState<string>('');
    const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
    
    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        const plainTextDesc = description.replace(/<[^>]*>?/gm, '').trim();
        if (!title.trim() && !plainTextDesc) return;
        
        const finalDescription = `[color:${selectedColor}] ${description}`;
        await addTodo(
            title || 'Untitled', 
            finalDescription.trim(), 
            dueDate || undefined,
            priority
        );
        setTitle('');
        setDescription('');
        setIsExpanded(false);
        setSelectedColor('teal');
        setDueDate('');
        setPriority('medium');
    };

    const [showArchived, setShowArchived] = useState(false);

    // Parse and group todos
    const activeTodos = useMemo(() => {
        const active = todos.filter(t => !t.description?.includes('[archived:true]'));
        return active.sort((a,b) => (a.order_index || 0) - (b.order_index || 0));
    }, [todos]);

    const archivedTodos = useMemo(() => todos.filter(t => t.description?.includes('[archived:true]')).sort((a,b) => (b.created_at || '').localeCompare(a.created_at || '')), [todos]);

    // Enforce 5 archived limit & auto-clear 7-day old completed items
    const vaultPurgeRun = useRef(false);
    useEffect(() => {
        if (!vaultPurgeRun.current && archivedTodos.length > 0) {
            vaultPurgeRun.current = true;
            const now = new Date();
            const sevenDaysAgo = subDays(now, 7);
            
            // Delete completed vault items older than 7 days
            archivedTodos.forEach(todo => {
                if (todo.is_completed) {
                    const desc = todo.description || '';
                    const archivedAtMatch = desc.match(/\[archived_at:([^\]]+)\]/);
                    const dateStr = archivedAtMatch ? archivedAtMatch[1] : todo.created_at;
                    if (dateStr) {
                        try {
                            const date = new Date(dateStr);
                            if (date < sevenDaysAgo) {
                                deleteTodo(todo.id);
                            }
                        } catch (e) {}
                    }
                }
            });
        }

        // Cap at 5 items
        if (archivedTodos.length > 5) {
            // Delete oldest (since they are sorted newest first, oldest are at the end)
            const toDelete = archivedTodos.slice(5);
            toDelete.forEach(todo => {
                deleteTodo(todo.id);
            });
        }
    }, [archivedTodos, deleteTodo]);

    // dnd-kit Drag and Drop Setup
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
    );

    const [activeId, setActiveId] = useState<string | null>(null);
    const isMounted = useMounted();

    const handleDragStart = (event: DragStartEvent) => {
        setActiveId(String(event.active.id));
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        setActiveId(null);
        if (!over) return;

        const activeIdStr = String(active.id);
        const overIdStr = String(over.id);
        if (activeIdStr === overIdStr) return;

        const activeTodo = activeTodos.find(t => t.id === activeIdStr);
        if (!activeTodo) return;

        // Determine target column color
        let targetColor: string | null = null;
        if (Object.keys(DEFAULT_LABELS).includes(overIdStr)) {
            targetColor = overIdStr;
        } else {
            const overTodo = activeTodos.find(t => t.id === overIdStr);
            if (overTodo) {
                const match = (overTodo.description || '').match(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i);
                targetColor = match ? match[1].toLowerCase() : 'teal';
            }
        }

        const rawDesc = activeTodo.description || '';
        const colorMatch = rawDesc.match(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i);
        const currentColor = colorMatch ? colorMatch[1].toLowerCase() : 'teal';

        if (targetColor && currentColor !== targetColor) {
            // Cross-column drop
            let newDesc = rawDesc;
            if (colorMatch) {
                newDesc = rawDesc.replace(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i, `[color:${targetColor}] `);
            } else {
                newDesc = `[color:${targetColor}] ${rawDesc}`;
            }
            updateTodo(activeIdStr, { description: newDesc });
            return;
        }

        // Within-column reorder
        const sortColumn = (columnTodos: TodoItem[]) => {
            return [...columnTodos].sort((a, b) => {
                const aPinned = a.description?.includes('[pinned:true]') ? 1 : 0;
                const bPinned = b.description?.includes('[pinned:true]') ? 1 : 0;
                if (aPinned !== bPinned) return bPinned - aPinned;
        
                const aOrder = a.order_index ?? 0;
                const bOrder = b.order_index ?? 0;
                if (aOrder !== bOrder) return aOrder - bOrder;
        
                if (a.due_date && b.due_date) {
                    const dateCmp = new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
                    if (dateCmp !== 0) return dateCmp;
                } else if (a.due_date) {
                    return -1;
                } else if (b.due_date) {
                    return 1;
                }
        
                return (b.created_at || '').localeCompare(a.created_at || '');
            });
        };

        const columnTodos = sortColumn(activeTodos.filter(t => {
            const match = (t.description || '').match(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i);
            const c = match ? match[1].toLowerCase() : 'teal';
            return c === currentColor;
        }));

        const oldIndex = columnTodos.findIndex(t => t.id === activeIdStr);
        const newIndex = columnTodos.findIndex(t => t.id === overIdStr);

        if (oldIndex !== -1 && newIndex !== -1) {
            const newColumnOrder = arrayMove(columnTodos, oldIndex, newIndex);
            
            // Reconstruct global todos array to preserve absolute order for other columns
            const newTodos = [...todos];
            const globalIndices = columnTodos.map(ct => todos.findIndex(t => t.id === ct.id)).sort((a, b) => a - b);
            
            newColumnOrder.forEach((item, i) => {
                const globalIndex = globalIndices[i];
                if (globalIndex !== -1) {
                    newTodos[globalIndex] = item;
                }
            });
            
            reorderTodos(newTodos);
        }
    };

    // Columns (sort using the same logic)
    const sortColumnLogic = (a: TodoItem, b: TodoItem) => {
        const aPinned = a.description?.includes('[pinned:true]') ? 1 : 0;
        const bPinned = b.description?.includes('[pinned:true]') ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;

        const aOrder = a.order_index ?? 0;
        const bOrder = b.order_index ?? 0;
        if (aOrder !== bOrder) return aOrder - bOrder;

        if (a.due_date && b.due_date) {
            const dateCmp = new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
            if (dateCmp !== 0) return dateCmp;
        } else if (a.due_date) {
            return -1;
        } else if (b.due_date) {
            return 1;
        }

        return (b.created_at || '').localeCompare(a.created_at || '');
    };

    const columns = (Object.keys(DEFAULT_LABELS) as Array<keyof typeof DEFAULT_LABELS>).map(color => {
        const columnTodos = activeTodos.filter(t => {
            const match = (t.description || '').match(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i);
            const c = match ? match[1].toLowerCase() : 'teal';
            return c === color;
        });

        return {
            color,
            label: labels[color],
            todos: [...columnTodos].sort(sortColumnLogic)
        };
    });

    // Mobile column pager (presentation only — drives the existing horizontal scroller)
    const boardScrollRef = useRef<HTMLDivElement>(null);
    const [visibleColumn, setVisibleColumn] = useState(0);
    const collisionDetection = useMemo(() => inColumnUnder(Object.keys(DEFAULT_LABELS), () => boardScrollRef.current?.getBoundingClientRect()), []);

    // One "page" = a column plus the gap between columns, measured from the live DOM
    const getColumnStep = () => {
        const scroller = boardScrollRef.current;
        if (!scroller) return 0;
        const row = scroller.firstElementChild as HTMLElement | null;
        const firstColumn = row?.firstElementChild as HTMLElement | null;
        if (!row || !firstColumn) return 0;
        const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
        return firstColumn.getBoundingClientRect().width + gap;
    };

    const scrollToColumn = (index: number) => {
        const scroller = boardScrollRef.current;
        const step = getColumnStep();
        if (!scroller || !step) return;
        const clamped = Math.max(0, Math.min(columns.length - 1, index));
        scroller.scrollTo({ left: clamped * step, behavior: 'smooth' });
    };

    // Keep the label/index in sync with manual swipes
    useEffect(() => {
        const scroller = boardScrollRef.current;
        if (!scroller) return;
        const handleScroll = () => {
            const step = getColumnStep();
            if (!step) return;
            const index = Math.round(scroller.scrollLeft / step);
            setVisibleColumn(Math.max(0, Math.min(columns.length - 1, index)));
        };
        scroller.addEventListener('scroll', handleScroll, { passive: true });
        return () => scroller.removeEventListener('scroll', handleScroll);
    }, [columns.length]);

    // Weekly Stats Logic
    const weeklyStats = useMemo(() => {
        const now = new Date();
        const start = startOfWeek(now, { weekStartsOn: 1 });
        const end = endOfWeek(now, { weekStartsOn: 1 });

        let addedCount = 0;
        let completedCount = 0;

        todos.forEach(todo => {
            // Count Added
            if (todo.created_at) {
                const createdDate = new Date(todo.created_at);
                if (isWithinInterval(createdDate, { start, end })) {
                    addedCount++;
                }
            }

            // Count Completed
            const desc = todo.description || '';
            const completedMatch = desc.match(/\[completed:([^\]]+)\]/);
            if (completedMatch && completedMatch[1]) {
                const completedDate = new Date(completedMatch[1]);
                if (isWithinInterval(completedDate, { start, end })) {
                    completedCount++;
                }
            }
        });

        const total = addedCount + completedCount;
        const addedWidth = total === 0 ? 50 : (addedCount / total) * 100;

        return { addedCount, completedCount, addedWidth };
    }, [todos]);

    return (
        <div className="flex flex-col h-full w-full min-w-0 bg-transparent overflow-hidden">

            {/* HERO CAPTURE AREA */}
            <div className="md:shrink-0 max-md:min-h-0 px-3.5 pt-2 md:pt-10 md:px-8 md:pb-6 flex flex-col items-center md:justify-center relative z-20 md:border-b border-[var(--glass-border)]">
                <div className="max-w-2xl w-full flex max-md:min-h-0 md:flex-col gap-2 md:gap-4">
                    <form onSubmit={handleAdd} className="w-full relative max-md:min-w-0 max-md:min-h-0 max-md:flex max-md:flex-col">
                        <div className={cn(
                            "bg-[var(--glass-bg)] backdrop-blur-2xl border border-[var(--glass-border)] rounded-3xl overflow-hidden shadow-lg transition-all duration-300 max-md:min-h-0 max-md:flex max-md:flex-col max-md:rounded-[22px] max-md:shadow-none",
                            isExpanded ? "ring-2 ring-[var(--color-primary)]/50 shadow-[0_0_40px_rgba(var(--color-primary-rgb),0.15)]" : "hover:border-[var(--glass-border-hover)]"
                        )}>
                            <input
                                type="text"
                                value={title}
                                onChange={e => setTitle(e.target.value)}
                                onFocus={() => setIsExpanded(true)}
                                placeholder={isExpanded ? "Title" : "What's on your mind?"}
                                className={cn(
                                    "w-full bg-transparent text-[var(--text-primary)] focus:outline-none placeholder:text-[var(--text-muted)] px-6 max-md:shrink-0 max-md:h-[42px] max-md:px-4 max-md:py-0",
                                    isExpanded ? "py-4 text-xl font-bold" : "py-6 text-2xl font-light md:text-center max-md:font-normal"
                                )}
                            />
                            <AnimatePresence>
                                {isExpanded && (
                                    <motion.div
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: 'auto', opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        className="overflow-hidden max-md:min-h-0 max-md:overflow-y-auto max-md:overscroll-contain"
                                    >
                                        <div className="px-6 max-md:px-3 pb-2">
                                            <RichTextEditor 
                                                content={description} 
                                                onChange={setDescription} 
                                                placeholder="Dump ideas, notes, or thoughts here..." 
                                            />
                                        </div>
                                        {/* On a phone its two halves stand by themselves, so that the buttons stay in sight above a keyboard */}
                                        <div className="max-md:contents flex flex-col sm:flex-row flex-wrap items-start sm:items-center justify-between p-4 border-t border-[var(--glass-border)] bg-[var(--glass-bg-active)] dark:bg-white/[0.02] gap-4">
                                            <div className="flex flex-col sm:flex-row flex-wrap gap-2 max-md:gap-2.5 max-md:px-3 max-md:pt-1 max-md:pb-2.5 items-start sm:items-center w-full sm:w-auto">
                                                <div className="flex flex-wrap gap-2 max-md:gap-x-1.5 items-center w-full sm:w-auto">
                                                {(Object.keys(DEFAULT_LABELS) as Array<keyof typeof DEFAULT_LABELS>).map(c => (
                                                    <button
                                                        key={c}
                                                        type="button"
                                                        title={labels[c]}
                                                        onClick={() => setSelectedColor(c)}
                                                        className={cn(
                                                            "px-3 max-md:px-2.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1",
                                                            selectedColor === c ? COLOR_CLASSES[c] + " ring-1 ring-current" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] bg-[var(--glass-bg)] dark:bg-white/5"
                                                        )}
                                                    >
                                                        {labels[c]}
                                                    </button>
                                                ))}

                                                <div className="w-px h-6 bg-[var(--glass-border)] dark:bg-white/10 mx-2 hidden sm:block" />

                                                {/* Date Picker */}
                                                <div className="relative group/date w-full sm:w-auto max-md:w-auto max-md:flex-1 max-md:min-w-0">
                                                    <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-muted)] pointer-events-none group-focus-within/date:text-[var(--color-primary)] transition-colors z-10" />
                                                    <input
                                                        type="date"
                                                        value={dueDate}
                                                        onChange={(e) => setDueDate(e.target.value)}
                                                        className="pl-8 pr-3 py-1.5 rounded-full bg-[var(--glass-bg)] dark:bg-[#0a0a0c] border border-[var(--glass-border)] dark:border-white/10 text-xs font-semibold text-[var(--text-primary)] dark:text-white/80 hover:border-[var(--glass-border-hover)] dark:hover:border-white/20 focus:border-[var(--color-primary)] focus:ring-1 focus:ring-[var(--color-primary)] transition-all outline-none [&::-webkit-calendar-picker-indicator]:invert [&::-webkit-calendar-picker-indicator]:opacity-50 hover:[&::-webkit-calendar-picker-indicator]:opacity-100 cursor-pointer w-full sm:w-auto"
                                                    />
                                                </div>

                                                {/* Priority Dropdown */}
                                                <div className="relative group/priority w-full sm:w-auto max-md:w-auto max-md:flex-1 max-md:min-w-0">
                                                    <AlertCircle className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-muted)] pointer-events-none group-focus-within/priority:text-orange-500 dark:group-focus-within/priority:text-orange-400 transition-colors z-10" />
                                                    <select
                                                        value={priority}
                                                        onChange={(e) => setPriority(e.target.value as any)}
                                                        className={cn(
                                                            "pl-8 pr-7 py-1.5 rounded-full border text-xs font-bold transition-all outline-none appearance-none cursor-pointer w-full sm:w-auto",
                                                            priority === 'high' ? "bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400" :
                                                            priority === 'low' ? "bg-blue-500/10 border-blue-500/20 text-blue-600 dark:text-blue-400" :
                                                            "bg-[var(--glass-bg)] dark:bg-[#0a0a0c] border-[var(--glass-border)] dark:border-white/10 text-[var(--text-primary)] dark:text-white/80 hover:border-[var(--glass-border-hover)] dark:hover:border-white/20"
                                                        )}
                                                    >
                                                        <option value="low" className="bg-[var(--color-bg-secondary)] dark:bg-[#121214]">Low</option>
                                                        <option value="medium" className="bg-[var(--color-bg-secondary)] dark:bg-[#121214]">Medium</option>
                                                        <option value="high" className="bg-[var(--color-bg-secondary)] dark:bg-[#121214]">High</option>
                                                    </select>
                                                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--text-muted)] dark:text-white/40 pointer-events-none" />
                                                </div>
                                            </div>
                                            </div>
                                            <div className="flex gap-3 shrink-0 ml-auto w-full sm:w-auto justify-end mt-2 sm:mt-0 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:mt-0 max-md:px-3 max-md:py-2 max-md:border-t max-md:border-[var(--glass-border)] max-md:bg-[var(--color-bg-secondary)]">
                                                <button
                                                    type="button"
                                                    onClick={() => { setIsExpanded(false); setTitle(''); setDescription(''); setDueDate(''); setPriority('medium'); }}
                                                    className="px-4 py-2 text-xs font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
                                                >
                                                    Cancel
                                                </button>
                                                <button 
                                                    type="submit"
                                                    disabled={!title.trim() && !description.replace(/<[^>]*>?/gm, '').trim() && !description.includes('<table>') && !description.includes('<ul>') && !description.includes('<ol>')}
                                                    className="px-6 py-2 bg-[var(--text-primary)] text-[var(--color-bg-primary)] text-xs font-bold rounded-full disabled:opacity-30 hover:opacity-90 transition-all"
                                                >
                                                    Save
                                                </button>
                                            </div>
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </form>

                    <div className={cn("flex justify-end w-full max-md:w-auto max-md:shrink-0", isExpanded && "max-md:hidden")}>
                        <button
                            type="button"
                            onClick={() => setShowArchived(true)}
                            className="flex items-center gap-2 px-3 md:px-5 py-3 max-md:h-11 max-md:gap-1.5 max-md:py-0 max-md:text-xs rounded-full bg-[var(--glass-bg)] backdrop-blur-md border border-[var(--glass-border)] hover:border-[var(--glass-border-hover)] transition-all text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            <Archive className="w-4 h-4" />
                            <span className="md:hidden whitespace-nowrap">Vault {archivedTodos.length}/5</span>
                            <span className="hidden md:inline">Vault ({archivedTodos.length}/5)</span>
                        </button>
                    </div>

                    {/* WEEKLY STAT BAR */}
                    <div className="max-md:hidden w-full mt-4 flex flex-col gap-1.5 px-2">
                        <WeeklyStatsBar
                            added={weeklyStats.addedCount}
                            completed={weeklyStats.completedCount}
                        />
                    </div>
                </div>
            </div>

            {/* On a phone: the figures for the week, and which column is shown */}
            <div className="md:hidden shrink-0 h-9 pl-4 pr-1.5 flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <p className="min-w-0 truncate">
                    This week: {weeklyStats.addedCount} added, {weeklyStats.completedCount} done
                    {weeklyStats.addedCount > 0 && ` (${Math.round((weeklyStats.completedCount / weeklyStats.addedCount) * 100)}%)`}
                </p>
                {activeTodos.length > 0 && (
                    <div className="shrink-0 flex items-center">
                        <button
                            type="button"
                            aria-label="Previous column"
                            disabled={visibleColumn === 0}
                            onClick={() => scrollToColumn(visibleColumn - 1)}
                            className="w-11 h-9 flex items-center justify-center disabled:opacity-30"
                        >
                            <ChevronLeft className="w-5 h-5" />
                        </button>
                        <span className="font-semibold tabular-nums">
                            <span className="sr-only">{columns[visibleColumn]?.label}, </span>{visibleColumn + 1}/{columns.length}
                        </span>
                        <button
                            type="button"
                            aria-label="Next column"
                            disabled={visibleColumn === columns.length - 1}
                            onClick={() => scrollToColumn(visibleColumn + 1)}
                            className="w-11 h-9 flex items-center justify-center disabled:opacity-30"
                        >
                            <ChevronRight className="w-5 h-5" />
                        </button>
                    </div>
                )}
            </div>

            {/* KANBAN BOARD AREA */}
            <div ref={boardScrollRef} className={cn('flex-1 min-w-0 overflow-x-auto overflow-y-hidden md:snap-none', activeId ? 'snap-none' : 'snap-x snap-mandatory')}>
                {activeTodos.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center opacity-40 pointer-events-none pb-20">
                        <div className="w-20 h-20 rounded-3xl border border-dashed border-[var(--glass-border)] flex items-center justify-center mb-6 bg-[var(--glass-bg)]">
                            <Plus className="w-8 h-8 text-[var(--text-primary)]" />
                        </div>
                        <p className="text-lg font-light tracking-wide text-[var(--text-primary)]">Your mind is clear.</p>
                        <p className="text-sm font-medium tracking-wide mt-2">Capture ideas, notes, tasks and thoughts above.</p>
                    </div>
                ) : (
                    <DndContext 
                        sensors={sensors}
                        collisionDetection={collisionDetection}
                        autoScroll={SLOW_SCROLL}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                        onDragCancel={() => setActiveId(null)}
                    >
                        <div className="h-full flex w-max gap-4 max-md:gap-2.5 px-3.5 md:px-8 pt-0.5 md:pt-6 md:pb-8 items-start">
                            {columns.map(col => (
                                <KanbanColumn 
                                    key={col.color}
                                    color={col.color}
                                    label={col.label}
                                    todos={col.todos}
                                    onUpdateLabel={updateLabel}
                                    updateTodo={updateTodo}
                                    deleteTodo={deleteTodo}
                                />
                            ))}
                        </div>
                        {/* Not in the board: its blur would draw a held note away from the pointer */}
                        {isMounted && createPortal(
                            <DragOverlay>
                                {activeId ? (
                                    <div className="bg-[var(--glass-bg)] border border-[var(--color-primary)] rounded-2xl p-4 shadow-xl opacity-90">
                                        <h4 className="font-bold text-[var(--text-primary)] text-sm">
                                            {activeTodos.find(t => t.id === activeId)?.title || 'Dragging...'}
                                        </h4>
                                    </div>
                                ) : null}
                            </DragOverlay>,
                            document.body
                        )}
                    </DndContext>
                )}
            </div>

            {/* ARCHIVED VAULT MODAL */}
            <AnimatePresence>
                {showArchived && (
                    <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                        onClick={() => setShowArchived(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.95, y: 20, opacity: 0 }}
                            animate={{ scale: 1, y: 0, opacity: 1 }}
                            exit={{ scale: 0.95, y: 20, opacity: 0 }}
                            onClick={e => e.stopPropagation()}
                            className="bg-[var(--color-bg-secondary)] dark:bg-[#1c1c1e] border border-[var(--glass-border)] dark:border-white/10 rounded-3xl w-full max-w-lg flex flex-col shadow-lg dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden"
                        >
                            <div className="p-6 max-md:p-3.5 border-b border-[var(--glass-border)] dark:border-white/5 flex items-center justify-between bg-[var(--glass-bg-active)] dark:bg-black/20">
                                <div>
                                    <h3 className="text-xl font-bold text-[var(--text-primary)] dark:text-white flex items-center gap-2">
                                        <Archive className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                                        Mindspace Vault
                                    </h3>
                                    <p className="text-xs text-[var(--text-secondary)] dark:text-white/40 max-md:dark:text-white/60 mt-1">Stored ideas and completed tasks (Max 5)</p>
                                </div>
                                <button onClick={() => setShowArchived(false)} className="p-2 hover:bg-[var(--glass-bg)] dark:hover:bg-white/10 rounded-full text-[var(--text-tertiary)] dark:text-white/50 hover:text-[var(--text-primary)] dark:hover:text-white transition-colors">
                                    <Plus className="w-5 h-5 rotate-45" />
                                </button>
                            </div>
                            <div className="p-6 max-md:p-3.5 max-md:gap-2.5 flex flex-col gap-3 min-h-[200px] max-h-[60vh] overflow-y-auto">
                                {archivedTodos.length === 0 ? (
                                    <div className="flex-1 flex flex-col items-center justify-center opacity-50 py-8">
                                        <Archive className="w-10 h-10 mb-4 opacity-50" />
                                        <p className="text-sm font-medium text-[var(--text-primary)]">Vault is empty.</p>
                                    </div>
                                ) : (
                                    archivedTodos.map((todo) => (
                                        <div key={todo.id} className="p-4 max-md:p-3.5 rounded-xl bg-[var(--glass-bg)] dark:bg-white/5 border border-[var(--glass-border)] dark:border-white/10 flex items-start justify-between gap-4 group hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/10 transition-colors">
                                            <div>
                                                <h4 className="font-bold text-sm text-[var(--text-primary)] dark:text-white opacity-60 line-through">{todo.title || 'Untitled'}</h4>
                                                <div className="text-xs text-[var(--text-secondary)] dark:text-white/40 mt-1 line-clamp-2" dangerouslySetInnerHTML={{ __html: cleanHtml(todo.description?.replace(/\[.*?\]/g, '').trim() || '') }} />
                                                <p className="text-[10px] text-[var(--text-muted)] dark:text-white/30 uppercase tracking-widest mt-3">Archived</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button 
                                                    onClick={() => {
                                                        const newDesc = todo.description?.replace(/\[archived:true\]/g, '').replace(/\[completed:[^\]]+\]/g, '').replace(/\[archived_at:[^\]]+\]/g, '').trim() || '';
                                                        updateTodo(todo.id, { description: newDesc, isCompleted: false });
                                                    }}
                                                    className="p-2 bg-blue-500/10 text-blue-400 hover:bg-blue-500 hover:text-white rounded-lg opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-all shrink-0"
                                                    title="Unvault note"
                                                >
                                                    <RotateCcw className="w-4 h-4" />
                                                </button>
                                                <button 
                                                    onClick={() => deleteTodo(todo.id)}
                                                    className="p-2 bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white rounded-lg opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-all shrink-0"
                                                    title="Delete note"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

function KanbanColumn({ color, label, todos, onUpdateLabel, updateTodo, deleteTodo }: any) {
    const [isEditingLabel, setIsEditingLabel] = useState(false);
    const [editLabel, setEditLabel] = useState(label);

    const { setNodeRef } = useDroppable({ id: color });

    const handleLabelSave = () => {
        setIsEditingLabel(false);
        if (editLabel.trim() !== label) {
            onUpdateLabel(color, editLabel.trim());
        }
    };

    return (
        <div 
            ref={setNodeRef}
            className="flex flex-col gap-4 max-md:gap-2 h-full w-[calc(100vw_-_50px)] shrink-0 snap-center md:w-auto md:flex-1 md:min-w-[200px]"
        >
            {/* Column Header */}
            <div className="flex items-center justify-between px-1">
                <div
                    className="flex items-center px-4 py-2 max-md:px-3 max-md:py-1.5 max-md:relative max-md:after:absolute max-md:after:-inset-1.5 rounded-full bg-[var(--glass-bg)] dark:bg-[#0a0a0c]/80 border border-[var(--glass-border)] dark:border-white/[0.08] transition-colors w-fit shadow-sm group cursor-pointer hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/[0.04]"
                    onClick={() => setIsEditingLabel(true)}
                >
                    <div className={cn("w-2 h-2 rounded-full mr-3 max-md:mr-2 shadow-[0_0_8px_currentColor]", COLOR_DOT_CLASSES[color as keyof typeof COLOR_DOT_CLASSES])} />
                    {isEditingLabel ? (
                        <input
                            autoFocus
                            value={editLabel}
                            onChange={e => setEditLabel(e.target.value)}
                            onBlur={handleLabelSave}
                            onKeyDown={e => e.key === 'Enter' && handleLabelSave()}
                            onClick={e => e.stopPropagation()}
                            className="bg-transparent border-none outline-none w-24 font-medium text-sm text-[var(--text-primary)] dark:text-white/90"
                        />
                    ) : (
                        <h3 className="font-medium text-sm text-[var(--text-primary)] dark:text-white/90 select-none flex items-center gap-2" title="Click to rename">
                            {label}
                            <Edit2 className="w-3 h-3 text-[var(--text-tertiary)] dark:text-white/0 max-md:dark:text-white/50 group-hover:text-[var(--text-secondary)] dark:group-hover:text-white/40 transition-colors" />
                        </h3>
                    )}
                </div>
                <span className="text-xs font-bold text-[var(--text-muted)] dark:text-white/30 max-md:dark:text-white/60 px-2">{todos.length}</span>
            </div>

            {/* Column Cards */}
            <SortableContext items={todos.map((t: TodoItem) => String(t.id))} strategy={verticalListSortingStrategy}>
                <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col gap-3 max-md:gap-2.5 pb-20 max-md:pb-[calc(var(--safe-bottom)+0.875rem)] scrollbar-hide">
                    {todos.map((todo: any) => (
                        <MindspaceCard 
                            key={todo.id}
                            todo={todo}
                            updateTodo={updateTodo}
                            deleteTodo={deleteTodo}
                        />
                    ))}
                </div>
            </SortableContext>
        </div>
    );
}

function MindspaceCard({ todo, updateTodo, deleteTodo }: any) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: String(todo.id) });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        touchAction: 'manipulation'
    };

    const [isModalOpen, setIsModalOpen] = useState(false);
    const aboveKeyboard = useAboveKeyboard();
    const isPhone = useIsPhone();
    const [editTitle, setEditTitle] = useState(todo.title || '');
    const [editDesc, setEditDesc] = useState('');
    const [editPriority, setEditPriority] = useState(todo.priority || 'medium');
    const [editDueDate, setEditDueDate] = useState(todo.due_date ? todo.due_date.split('T')[0] : '');
    
    const rawDescription = todo.description || '';
    const isPinned = rawDescription.includes('[pinned:true]');
    const colorMatch = rawDescription.match(/^\[color:(teal|purple|orange|blue|pink)\]\s*/i);
    const displayColor = colorMatch ? colorMatch[1].toLowerCase() as keyof typeof DEFAULT_LABELS : 'teal';
    
    // Clean description for display
    let displayDescription = colorMatch ? rawDescription.substring(colorMatch[0].length).trim() : rawDescription;
    displayDescription = displayDescription.replace(/\[pinned:true\]/g, '')
                                            .replace(/\[completed:[^\]]+\]/g, '')
                                            .replace(/\[archived_at:[^\]]+\]/g, '')
                                            .replace(/\[archived:true\]/g, '')
                                            .trim();

    const togglePin = (e: React.MouseEvent) => {
        e.stopPropagation();
        let newDesc = rawDescription;
        if (isPinned) {
            newDesc = newDesc.replace(/\[pinned:true\]/g, '').trim();
        } else {
            newDesc = newDesc + ' [pinned:true]';
        }
        updateTodo(todo.id, { description: newDesc });
    };

    const openModal = () => {
        setEditTitle(todo.title || '');
        setEditDesc(displayDescription);
        setEditPriority(todo.priority || 'medium');
        setEditDueDate(todo.due_date ? new Date(todo.due_date).toISOString().split('T')[0] : '');
        setIsModalOpen(true);
    };

    const saveEdit = (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        let finalDesc = `[color:${displayColor}] ${editDesc}`;
        if (isPinned) finalDesc += ' [pinned:true]';
        
        let formattedDate = null;
        if (editDueDate) {
            try {
                formattedDate = new Date(editDueDate).toISOString();
            } catch (e) {}
        }

        updateTodo(todo.id, { 
            title: editTitle.trim() || 'Untitled',
            description: finalDesc,
            priority: editPriority,
            due_date: formattedDate
        });
        setIsModalOpen(false);
    };

    const timeAgo = todo.created_at ? formatDistanceToNow(new Date(todo.created_at), { addSuffix: true }) : 'Just now';

    const editor = (
        <AnimatePresence>
            {isModalOpen && (
                <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 max-md:p-3.5 bg-black/60 backdrop-blur-sm"
                    style={aboveKeyboard}
                    onClick={() => setIsModalOpen(false)}
                >
                    <motion.div
                        initial={{ scale: 0.95, y: 20, opacity: 0 }}
                        animate={{ scale: 1, y: 0, opacity: 1 }}
                        exit={{ scale: 0.95, y: 20, opacity: 0 }}
                        onClick={e => e.stopPropagation()}
                        className="bg-[var(--color-bg-secondary)] dark:bg-[#1c1c1e] border border-[var(--glass-border)] dark:border-white/10 rounded-2xl w-full max-w-2xl max-md:h-full md:max-h-[85vh] flex flex-col shadow-lg dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden"
                    >
                        {/* Modal Header */}
                        <div className="flex items-center justify-between p-4 max-md:px-3.5 max-md:py-2 md:p-6 border-b border-[var(--glass-border)] dark:border-white/5 bg-[var(--glass-bg-active)] dark:bg-black/10">
                            <input
                                autoFocus
                                value={editTitle}
                                onChange={e => setEditTitle(e.target.value)}
                                className="font-bold text-xl md:text-2xl text-[var(--text-primary)] bg-transparent border-none outline-none flex-1 max-md:min-w-0 placeholder:text-[var(--text-muted)]"
                                placeholder="Note title"
                            />
                            <div className="flex items-center gap-2 shrink-0 ml-4">
                                <button
                                    onClick={togglePin}
                                    className={cn(
                                        "p-2 rounded-full transition-colors",
                                        isPinned ? "text-[var(--color-primary)] dark:text-white bg-[var(--color-primary)]/10 dark:bg-white/20" : "text-[var(--text-tertiary)] dark:text-white/40 hover:bg-[var(--glass-bg)] dark:hover:bg-white/10"
                                    )}
                                    title={isPinned ? "Unpin" : "Pin"}
                                >
                                    {isPinned ? <Pin className="w-4 h-4 fill-current" /> : <Pin className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>

                        {/* Modal Body: Editor */}
                        <div className="flex-1 overflow-hidden flex flex-col p-4 max-md:p-2.5 md:p-6 bg-[var(--glass-bg-active)] dark:bg-black/20 min-h-0 min-w-0 max-w-full">
                            <RichTextEditor
                                content={editDesc}
                                onChange={setEditDesc}
                                placeholder="Write your note here... Use the toolbar above for formatting, lists, and tables."
                                fillsPhone
                                minHeight="300px"
                                maxHeight="45vh"
                            />
                        </div>

                        {/* Modal Footer */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 max-md:gap-1.5 p-4 max-md:px-2.5 max-md:py-2 md:px-6 md:py-4 border-t border-[var(--glass-border)] dark:border-white/5 bg-[var(--color-bg-secondary)] dark:bg-[#1c1c1e]">
                            <div className="flex md:flex-wrap items-center gap-2 md:gap-3">
                                <div className="relative group flex items-center max-md:flex-1 max-md:min-w-0">
                                    <div className="absolute left-3 pointer-events-none text-[var(--text-muted)] dark:text-white/40 group-hover:text-[var(--text-secondary)] dark:group-hover:text-white/60 transition-colors">
                                        <CalendarIcon className="w-4 h-4" />
                                    </div>
                                    <input
                                        type="date"
                                        value={editDueDate}
                                        onChange={e => setEditDueDate(e.target.value)}
                                        className="appearance-none max-md:w-full max-md:min-w-0 bg-[var(--glass-bg)] dark:bg-[#0a0a0c] border border-[var(--glass-border)] dark:border-white/10 rounded-xl px-4 py-2 pl-9 text-xs font-medium text-[var(--text-primary)] dark:text-white/80 outline-none hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/5 focus:border-[var(--color-primary)] dark:focus:border-white/20 transition-all cursor-pointer min-w-[130px] [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:opacity-0"
                                        title="Due Date"
                                    />
                                </div>
                                <div className="relative group flex items-center max-md:flex-1 max-md:min-w-0">
                                    <select
                                        value={editPriority}
                                        onChange={e => setEditPriority(e.target.value)}
                                        className={cn(
                                            "appearance-none max-md:w-full bg-[var(--glass-bg)] dark:bg-[#0a0a0c] border border-[var(--glass-border)] dark:border-white/10 rounded-xl px-4 py-2 pr-9 text-xs font-medium outline-none hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/5 focus:border-[var(--color-primary)] dark:focus:border-white/20 transition-all cursor-pointer",
                                            editPriority === 'high' ? 'text-red-600 dark:text-red-400' : editPriority === 'low' ? 'text-blue-600 dark:text-blue-400' : 'text-[var(--text-primary)] dark:text-white/80'
                                        )}
                                        title="Priority"
                                    >
                                        <option value="low" className="bg-[var(--color-bg-secondary)] dark:bg-[#0a0a0c] text-blue-600 dark:text-blue-400">Low Priority</option>
                                        <option value="medium" className="bg-[var(--color-bg-secondary)] dark:bg-[#0a0a0c] text-[var(--text-primary)] dark:text-white">Medium Priority</option>
                                        <option value="high" className="bg-[var(--color-bg-secondary)] dark:bg-[#0a0a0c] text-red-600 dark:text-red-400">High Priority</option>
                                    </select>
                                    <div className="absolute right-3 pointer-events-none text-[var(--text-muted)] dark:text-white/40 group-hover:text-[var(--text-secondary)] dark:group-hover:text-white/60 transition-colors">
                                        <ChevronDown className="w-4 h-4" />
                                    </div>
                                </div>

                                <button
                                    onClick={(e) => { e.stopPropagation(); deleteTodo(todo.id); }}
                                    className="p-2 ml-1 md:ml-2 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 text-[var(--text-tertiary)] dark:text-white/30 rounded-xl transition-all shrink-0 border border-transparent hover:border-red-500/20"
                                    title="Delete Note"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="flex items-center gap-3 self-end sm:self-auto">
                                <button
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 text-xs uppercase font-bold text-[var(--text-tertiary)] dark:text-white/50 hover:text-[var(--text-primary)] dark:hover:text-white transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={saveEdit}
                                    className="px-6 py-2 bg-[var(--lg-primary-bg)] dark:bg-white/10 hover:bg-[var(--lg-primary-bg-hover)] dark:hover:bg-white/20 text-[var(--text-primary)] dark:text-white text-xs uppercase font-bold rounded-lg transition-all shadow-[var(--lg-primary-shadow)] dark:shadow-lg border border-[var(--lg-primary-border)] dark:border-white/10"
                                >
                                    Save Note
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );

    return (
        <>
            {/* The small card on the board */}
            <div
                ref={setNodeRef}
                onClick={openModal}
                className={cn(
                    "group relative bg-[var(--glass-bg)] dark:bg-[#1c1c1e] hover:bg-[var(--glass-bg-hover)] dark:hover:bg-[#2c2c2e] border border-[var(--glass-border)] dark:border-white/[0.05] rounded-2xl p-4 max-md:px-3.5 max-md:pt-3 max-md:pb-1 transition-all duration-200 cursor-pointer flex flex-col gap-2 max-md:gap-1.5",
                    isDragging ? "opacity-30 scale-95" : "opacity-100",
                    isPinned && "border-[var(--color-primary)]/30 dark:border-white/20 bg-[var(--color-primary)]/10 dark:bg-white/5"
                )}
                style={{
                    ...style,
                    boxShadow: isDragging ? 'none' : 'var(--shadow-sm)'
                }}
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                        {/* DRAG HANDLE */}
                        <div
                            {...attributes}
                            {...listeners}
                            className="mt-0.5 max-md:relative max-md:touch-none max-md:after:absolute max-md:after:-inset-3.5 cursor-grab active:cursor-grabbing text-[var(--text-tertiary)] dark:text-white/20 max-md:dark:text-white/50 hover:text-[var(--text-secondary)] dark:hover:text-white/60 transition-colors"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <GripHorizontal className="w-4 h-4" />
                        </div>
                        <h4 className={cn("font-bold text-[var(--text-primary)] text-sm leading-tight", todo.is_completed && "line-through opacity-40 max-md:opacity-60")}>
                            {todo.title || 'Untitled'}
                        </h4>
                    </div>
                    <button
                        onClick={togglePin}
                        className={cn(
                            "p-1.5 max-md:p-2 rounded-full transition-colors shrink-0 -mt-1 -mr-1 max-md:-mt-2 max-md:-mr-2",
                            isPinned ? "text-[var(--color-primary)] dark:text-white bg-[var(--color-primary)]/10 dark:bg-white/20" : "text-[var(--text-tertiary)] dark:text-white/20 max-md:dark:text-white/50 hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/10 opacity-100 md:opacity-0 md:group-hover:opacity-100"
                        )}
                    >
                        {isPinned ? <Pin className="w-3.5 h-3.5 fill-current" /> : <Pin className="w-3.5 h-3.5" />}
                    </button>
                </div>

                {displayDescription && (
                    <div
                        className="text-xs text-[var(--text-secondary)] dark:text-white/60 leading-relaxed [&_p]:m-0 [&_ul]:pl-4 [&_ul]:list-disc line-clamp-3"
                        dangerouslySetInnerHTML={{ __html: cleanHtml(displayDescription) }}
                    />
                )}

                <div className="flex items-center justify-between mt-2 pt-2 max-md:mt-1 max-md:pt-0 border-t border-[var(--glass-border)] dark:border-white/[0.05]">
                    <span className="text-[10px] font-medium text-[var(--text-muted)] max-md:text-[var(--text-secondary)] dark:text-white/30 max-md:dark:text-white/60 uppercase tracking-wider">{timeAgo}</span>

                    <div className="flex items-center gap-1 max-md:gap-0 max-md:-mr-3 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                const todayStr = format(new Date(), 'yyyy-MM-dd');
                                const newDesc = (todo.description || '') + ` [archived:true] [completed:${todayStr}] [archived_at:${todayStr}]`;
                                updateTodo(todo.id, { isCompleted: true, description: newDesc.trim() });
                            }}
                            className="p-1.5 max-md:w-11 max-md:h-9 max-md:flex max-md:items-center max-md:justify-center hover:text-green-600 dark:hover:text-green-400 hover:bg-green-500/10 rounded-md transition-colors text-[var(--text-tertiary)] dark:text-white/30 max-md:dark:text-white/60"
                            title="Mark as done and vault"
                        >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                            onClick={(e) => { e.stopPropagation(); deleteTodo(todo.id); }}
                            className="p-1.5 max-md:w-11 max-md:h-9 max-md:flex max-md:items-center max-md:justify-center hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors text-[var(--text-tertiary)] dark:text-white/30 max-md:dark:text-white/60"
                            title="Delete note"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>

            {/* On a phone over the whole screen, not under the bar at its top */}
            {isPhone ? createPortal(editor, document.querySelector('.app-frame') ?? document.body) : editor}
        </>
    );
}
