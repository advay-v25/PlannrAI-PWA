'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useIsPhone } from '@/hooks/use-is-phone';
import { useMounted } from '@/hooks/use-mounted';
import { motion } from 'framer-motion';
import { Lock, Sparkles, Calendar, Activity, Target, Compass } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The widest orbit on a phone. What is left over is for the icons on it, which come closer to the eye at the front. */
const PHONE_ORBIT = 'min(100vw - 76px, 420px)';

export function OrbitalScheduleEngine({ className }: { className?: string }) {
    const mounted = useMounted();
    const isPhone = useIsPhone();
    // Scrolled away it stands still
    const ref = useRef<HTMLDivElement>(null);
    const [isSeen, setIsSeen] = useState(true);
    useEffect(() => {
        if (!mounted || !ref.current) return;
        const observer = new IntersectionObserver(([entry]) => setIsSeen(entry.isIntersecting));
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [mounted]);

    // Premium nodes inspired by Stitch generation
    const nodes = [
        { Icon: Compass, label: 'Coach', ring: 0, angle: 30 },
        { Icon: Target, label: 'Focus', ring: 0, angle: 150 },
        { Icon: Lock, label: 'Anchor', ring: 1, angle: 80 },
        { Icon: Activity, label: 'Body', ring: 1, angle: 260 },
        { Icon: Calendar, label: 'Craft', ring: 2, angle: 210 },
    ];

    // Massive, space-scale rings
    const rings = [
        { size: 500, speed: 60, border: 'border-white/5 border-[1px]' },
        { size: 750, speed: -90, border: 'border-white/5 border-[1px]' },
        { size: 1000, speed: 120, border: 'border-white/5 border-[1px]' },
    ];

    /** One round after the other, in CSS so that it goes on while the page is busy */
    const turning = (seconds: number, isBack: boolean, from = 0) => ({
        '--from': `${from}deg`,
        animation: `orbit ${seconds}s linear infinite ${isBack ? 'reverse' : 'normal'}`,
        animationPlayState: isSeen ? 'running' : 'paused',
    } as React.CSSProperties);

    /** A length of the laptop's drawing. On a phone every orbit stays inside the screen. */
    const length = (px: number) => (isPhone ? `calc(${PHONE_ORBIT} * ${px / rings[2].size})` : `${px}px`);

    if (!mounted) return <div className={cn("relative w-full aspect-square", className)} />;

    return (
        <div ref={ref} className={cn("relative w-full aspect-square flex items-center justify-center pointer-events-none", className)}>
            <div className="absolute inset-0 flex items-center justify-center" style={{ perspective: '1200px' }}>
                
                {/* Massive Ambient Nebula Bloom */}
                <div className="orbit-bloom absolute w-[1720px] h-[1720px] shrink-0 mix-blend-screen pointer-events-none" />

                {/* 3D Rotated Plane */}
                <motion.div 
                    className="relative w-full h-full flex items-center justify-center pointer-events-none"
                    animate={{ rotateX: 60, rotateZ: -10 }}
                    transition={{ duration: 0 }}
                    style={{ transformStyle: 'preserve-3d' }}
                >

                    {/* Massive Orbital Tracks with Comet Tails */}
                    {rings.map((ring, idx) => (
                        <div
                            key={`ring-${idx}`}
                            className={cn("absolute rounded-full", ring.border)}
                            style={{ 
                                width: length(ring.size),
                                height: length(ring.size),
                                transformStyle: 'preserve-3d',
                                ...turning(Math.abs(ring.speed), ring.speed < 0),
                            }}
                        >
                            {/* Soft Comet Tail */}
                            <div className="absolute inset-0 rounded-full border-[1.5px] border-purple-400 shadow-[0_0_15px_#a855f7]" style={{
                                maskImage: 'conic-gradient(from 0deg, transparent 0%, transparent 60%, black 100%)',
                                WebkitMaskImage: 'conic-gradient(from 0deg, transparent 0%, transparent 60%, black 100%)'
                            }} />
                            {/* Bright Comet Head */}
                            <div className="absolute top-[-2px] left-1/2 -translate-x-1/2 w-[4px] h-[4px] bg-white rounded-full shadow-[0_0_15px_3px_#d8b4fe]" />
                        </div>
                    ))}

                    {/* Orbiting Nodes (Premium Glassmorphism & Revolving) */}
                    {nodes.map((node, i) => {
                        const ring = rings[node.ring];
                        const radius = ring.size / 2;
                        const duration = Math.abs(ring.speed);

                        return (
                            <div 
                                key={`node-wrapper-${i}`} 
                                className="absolute inset-0 pointer-events-none" 
                                style={{ transform: `rotateZ(${node.angle}deg)`, transformStyle: 'preserve-3d' }}
                            >
                                <div
                                    className="absolute inset-0 pointer-events-none"
                                    style={{ transformStyle: 'preserve-3d', ...turning(duration, ring.speed < 0) }}
                                >
                                    <div
                                        className="absolute w-20 h-20 -ml-10 -mt-10 max-md:w-11 max-md:h-11 max-md:-ml-[22px] max-md:-mt-[22px] flex items-center justify-center z-20 pointer-events-auto"
                                        style={{
                                            left: `calc(50% + ${length(radius)})`,
                                            top: '50%',
                                            transformStyle: 'preserve-3d'
                                        }}
                                    >
                                        <div
                                            className="absolute inset-0 flex items-center justify-center"
                                            style={{ transformStyle: 'preserve-3d', ...turning(duration, ring.speed > 0, 10 - node.angle) }}
                                        >
                                            <motion.div
                                                className="w-full h-full border border-white/20 rounded-full bg-white/[0.05] backdrop-blur-xl max-md:backdrop-blur-none flex items-center justify-center group cursor-pointer transition-colors hover:bg-white/[0.1] hover:border-white/40"
                                                style={{
                                                    boxShadow: 'inset 0 2px 4px rgba(255,255,255,0.1), 0 8px 32px rgba(0,0,0,0.4)'
                                                }}
                                                initial={{ rotateX: -60 }}
                                                animate={{ rotateX: -60 }}
                                                whileHover={{ 
                                                    scale: 1.15, 
                                                    rotateX: -60,
                                                    boxShadow: 'inset 0 2px 4px rgba(255,255,255,0.2), 0 15px 40px rgba(0,0,0,0.6), inset 0 0 20px rgba(255,255,255,0.1)' 
                                                }}
                                            >
                                                <node.Icon className="w-8 h-8 max-md:w-5 max-md:h-5 text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.8)]" strokeWidth={1.5} />
                                                
                                                {/* Tooltip */}
                                                <div className="absolute -top-12 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-black/80 backdrop-blur-md text-white text-sm font-medium tracking-wide px-4 py-2 rounded-full border border-white/10 pointer-events-none whitespace-nowrap shadow-xl">
                                                    {node.label}
                                                </div>
                                            </motion.div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                </motion.div>
                
                {/* Deep Indigo Energy Core */}
                <div 
                    className="absolute rounded-full flex items-center justify-center z-30 pointer-events-none"
                    style={{ 
                        width: isPhone ? 64 : 140,
                        height: isPhone ? 64 : 140,
                    }}
                >
                    {/* The Indigo Star Core */}
                    <div
                        className="star-core absolute inset-0 rounded-full"
                        style={{
                            background: 'radial-gradient(circle at 40% 40%, #7c3aed 0%, #4c1d95 50%, #2e1065 100%)',
                            boxShadow: isPhone ? '0 0 28px 8px rgba(139, 92, 246, 0.6), 0 0 70px 24px rgba(88, 28, 135, 0.45), inset 0 0 10px rgba(255, 255, 255, 0.3)' : `
                                0 0 60px 20px rgba(139, 92, 246, 0.7),
                                0 0 150px 60px rgba(88, 28, 135, 0.5),
                                inset 0 0 20px rgba(255, 255, 255, 0.3)
                            `,
                            animationPlayState: isSeen ? 'running' : 'paused',
                        }}
                    />

                    {/* AI Spark (PlannrAI Logo) */}
                    <Sparkles className="w-12 h-12 max-md:w-6 max-md:h-6 text-white/90 z-40" strokeWidth={1.5} style={{ filter: 'drop-shadow(0 0 15px rgba(255,255,255,0.8))' }} />
                </div>
            </div>
        </div>
    );
}
