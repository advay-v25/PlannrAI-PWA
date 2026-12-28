'use client';

import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

/** What the weekly review shows until its numbers are there. */
export function AnalyzingWeek({ message, children }: { message: string; children?: ReactNode }) {
    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.98, filter: 'blur(10px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.98, filter: 'blur(10px)' }}
            className="w-full flex-1 flex flex-col items-center justify-center py-10 max-md:pt-0 md:py-20 relative"
        >
            {/* The Premium Thick Heartbeat Path extending across the screen */}
            <div className="relative z-10 w-full h-72 mb-16 max-md:h-40 max-md:mb-6 flex items-center justify-center pointer-events-none">
                <div className="absolute left-1/2 -translate-x-1/2 w-[200vw] md:w-[100vw] h-full flex items-center justify-center">
                    <svg className="w-full h-full overflow-visible drop-shadow-[0_0_30px_rgba(217,70,239,0.5)]" viewBox="0 0 1000 300" preserveAspectRatio="none">
                        <defs>
                            <linearGradient id="premium-pulse" x1="0" y1="0" x2="1" y2="0">
                                <stop offset="0%" stopColor="transparent" />
                                <stop offset="30%" stopColor="#7c3aed" /> {/* violet-600 */}
                                <stop offset="50%" stopColor="#d946ef" /> {/* fuchsia-500 */}
                                <stop offset="70%" stopColor="#f472b6" /> {/* pink-400 */}
                                <stop offset="100%" stopColor="transparent" />
                            </linearGradient>
                            <filter id="ultra-glow" x="-50%" y="-50%" width="200%" height="200%">
                                <feGaussianBlur stdDeviation="10" result="blur1" />
                                <feGaussianBlur stdDeviation="24" result="blur2" />
                                <feMerge>
                                    <feMergeNode in="blur2" />
                                    <feMergeNode in="blur1" />
                                    <feMergeNode in="SourceGraphic" />
                                </feMerge>
                            </filter>
                            <filter id="core-glow" x="-20%" y="-20%" width="140%" height="140%">
                                <feGaussianBlur stdDeviation="3" />
                            </filter>
                        </defs>
                        
                        {/* Thick Ambient Background Track */}
                        <path 
                            d="M 0 150 L 350 150 L 380 70 L 410 230 L 450 30 L 490 270 L 530 80 L 570 200 L 610 120 L 650 150 L 1000 150" 
                            stroke="url(#premium-pulse)" 
                            strokeWidth="16" 
                            strokeOpacity="0.2"
                            fill="none" 
                            strokeLinejoin="round"
                            strokeLinecap="round"
                        />

                        {/* Deep Glowing Aura Trail */}
                        <motion.path 
                            d="M 0 150 L 350 150 L 380 70 L 410 230 L 450 30 L 490 270 L 530 80 L 570 200 L 610 120 L 650 150 L 1000 150" 
                            stroke="url(#premium-pulse)" 
                            strokeWidth="24" 
                            fill="none" 
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            filter="url(#ultra-glow)"
                            initial={{ pathLength: 0.5, pathOffset: -0.5 }}
                            animate={{ pathOffset: 1 }}
                            transition={{ duration: 3.5, repeat: Infinity, ease: 'linear' }}
                        />

                        {/* The Thick Solid Colorful Tube */}
                        <motion.path 
                            d="M 0 150 L 350 150 L 380 70 L 410 230 L 450 30 L 490 270 L 530 80 L 570 200 L 610 120 L 650 150 L 1000 150" 
                            stroke="url(#premium-pulse)" 
                            strokeWidth="12" 
                            fill="none" 
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            initial={{ pathLength: 0.35, pathOffset: -0.35 }}
                            animate={{ pathOffset: 1.15 }}
                            transition={{ duration: 3.5, repeat: Infinity, ease: 'linear' }}
                        />

                        {/* Bright White Volume Core */}
                        <motion.path 
                            d="M 0 150 L 350 150 L 380 70 L 410 230 L 450 30 L 490 270 L 530 80 L 570 200 L 610 120 L 650 150 L 1000 150" 
                            stroke="#ffffff" 
                            strokeWidth="4" 
                            fill="none" 
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            filter="url(#core-glow)"
                            initial={{ pathLength: 0.25, pathOffset: -0.25 }}
                            animate={{ pathOffset: 1.25 }}
                            transition={{ duration: 3.5, repeat: Infinity, ease: 'linear' }}
                        />
                    </svg>
                </div>
            </div>

            {/* Text Area */}
            <div className="relative z-10 text-center flex flex-col items-center px-4">
                <h3 className="text-4xl md:text-5xl font-black tracking-tighter max-md:tracking-tight max-md:text-[var(--text-primary)] md:text-transparent md:bg-clip-text md:bg-gradient-to-br md:from-white md:to-purple-200 md:drop-shadow-sm mb-4 max-md:mb-1">
                    Analyzing Your Week
                </h3>
                
                <div className="h-10 flex items-center justify-center">
                    <AnimatePresence mode="wait">
                        <motion.p
                            key={message}
                            initial={{ opacity: 0, y: 15, filter: 'blur(8px)' }}
                            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                            exit={{ opacity: 0, y: -15, filter: 'blur(8px)' }}
                            transition={{ duration: 0.5, ease: "easeOut" }}
                            className="text-lg md:text-xl font-bold text-purple-300/80 max-md:text-sm max-md:text-purple-800 max-md:dark:text-purple-300 tracking-wide"
                        >
                            {message}
                        </motion.p>
                    </AnimatePresence>
                </div>
                {children}
            </div>
        </motion.div>
    );
}
