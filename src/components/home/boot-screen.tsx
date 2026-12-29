'use client';

import { motion } from 'framer-motion';
import { LoadProblem, useLoad } from '@/components/ui/handoff';

/** The start of the app, until the day has arrived. */
export function BootScreen({ hasFailed = false, onRetry }: { hasFailed?: boolean; onRetry?: () => void }) {
    const { phase, restart } = useLoad(true, hasFailed);
    return (
        <div data-boot className="h-full bg-[var(--color-bg-primary)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6 relative overflow-hidden font-mono">
            {/* Immersive background glow */}
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(168,85,247,0.08)_0%,transparent_60%)]" />
            
            {/* Boot Sequence Container */}
            <div className="relative z-10 w-full max-w-md flex flex-col items-center">
                {/* Sci-fi Orb Core */}
                <div className="relative w-32 h-32 mb-10 flex items-center justify-center">
                    {/* The blur lies still in what pulses, so that it is painted once */}
                    <div className="absolute inset-0 animate-pulse">
                        <div className="absolute inset-0 bg-orange-500 rounded-full blur-[50px] opacity-20" />
                    </div>
                    <div className="absolute inset-2 border-[1px] border-orange-500/30 rounded-full opacity-60 animate-ping" style={{ animationDuration: '3s' }} />
                    <div className="absolute inset-6 border-[2px] border-l-orange-500 border-r-purple-500 border-t-transparent border-b-transparent rounded-full animate-spin" style={{ animationDuration: '2s' }} />
                    <div className="absolute inset-10 border-[1px] border-purple-500/50 border-t-transparent rounded-full animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                    <div className="w-4 h-4 bg-[var(--text-primary)] rounded-full shadow-[0_0_20px_rgba(255,255,255,0.5)] dark:shadow-[0_0_20px_rgba(255,255,255,1)] animate-pulse" />
                </div>
                
                {/* Boot Logs */}
                <div className="w-full bg-[var(--glass-bg)] backdrop-blur-md max-md:backdrop-blur-none border border-[var(--glass-border)] p-5 rounded-lg shadow-2xl relative">
                    <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-orange-500/50 to-transparent" />
                    
                    <div className="flex items-center justify-between mb-4 pb-2 border-b border-[var(--glass-border)]">
                        <h2 className="text-sm font-bold tracking-[0.2em] text-[var(--text-secondary)]">
                            PLANNRAI <span className="text-orange-500">OS</span>
                        </h2>
                        <span className="text-[10px] text-orange-500/70 animate-pulse">V2.5.0</span>
                    </div>
                    
                    <div className="space-y-2 text-[11px] text-[var(--text-secondary)] tracking-wider h-[80px]">
                        <div className="flex items-center gap-2">
                            <span className="text-purple-400">SYS</span>
                            <span className="animate-fade-in text-[var(--text-secondary)]">Establishing neural link...</span>
                        </div>
                        <div className="flex items-center gap-2" style={{ animationDelay: '0.4s' }}>
                            <span className="text-orange-400">SYNC</span>
                            <span className="animate-fade-in opacity-0" style={{ animationDelay: '0.4s', animationFillMode: 'forwards' }}>Loading timeline anchors...</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-emerald-400 opacity-0 animate-fade-in" style={{ animationDelay: '0.8s', animationFillMode: 'forwards' }}>OPT</span>
                            <span className="animate-fade-in opacity-0" style={{ animationDelay: '0.8s', animationFillMode: 'forwards' }}>Optimizing schedule matrix...</span>
                        </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="mt-4 h-[2px] w-full bg-[var(--glass-bg)] rounded-full overflow-hidden">
                        <motion.div 
                            className="h-full bg-gradient-to-r from-purple-500 to-orange-500"
                            initial={{ x: '-100%' }}
                            animate={{ x: 0 }}
                            transition={{ duration: 1.5, ease: "easeInOut" }}
                        />
                    </div>
                </div>
                {(phase === 'late' || phase === 'failed') && (
                    <LoadProblem
                        text={phase === 'late' ? 'Loading your day takes longer than usual.' : "Couldn't load your day."}
                        onRetry={onRetry && (() => { restart(); onRetry(); })}
                        className="w-full font-sans"
                    />
                )}
            </div>
        </div>
    );
}
