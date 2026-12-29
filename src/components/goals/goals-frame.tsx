import type { ReactNode } from 'react';

/** The Goals page without its goals: what is there before they are. */
export function GoalsFrame({ action, children }: { action: ReactNode; children: ReactNode }) {
    return (
        <div className="w-full min-h-full relative">
            {/* SVG organic ribbon flows — folded fabric effect */}
            <div className="absolute inset-0 pointer-events-none z-[-1]">
              <div aria-hidden className="page-ribbons" style={{ position: 'sticky', top: 0, height: '100dvh', width: '100%', overflow: 'hidden' }}>
                {/* Top shimmer line */}
                <div style={{
                  position: 'absolute', top: 0, left: 0, right: 0, height: '1px',
                  background: 'linear-gradient(to right, transparent, hsla(190,100%,70%,0.55) 40%, hsla(210,100%,65%,0.42) 65%, transparent)',
                }} />
                <svg
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.4, filter: 'blur(4px)' }}
                  viewBox="0 0 1440 900"
                  preserveAspectRatio="xMidYMid slice"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <defs>
                    <linearGradient id="goals-r1" x1="1440" y1="-100" x2="0" y2="900" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="hsla(190,100%,60%,0.22)" />
                      <stop offset="40%" stopColor="hsla(200,90%,40%,0.10)" />
                      <stop offset="100%" stopColor="hsla(210,60%,15%,0)" />
                    </linearGradient>
                    <linearGradient id="goals-r2" x1="1440" y1="200" x2="200" y2="900" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="hsla(200,90%,55%,0.14)" />
                      <stop offset="55%" stopColor="hsla(190,85%,45%,0.06)" />
                      <stop offset="100%" stopColor="transparent" />
                    </linearGradient>
                    <linearGradient id="goals-r3" x1="1" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsla(190,100%,50%,0.15)" />
                      <stop offset="100%" stopColor="transparent" />
                    </linearGradient>
                    <filter id="goals-shadow" x="-60%" y="-60%" width="220%" height="220%">
                      <feGaussianBlur stdDeviation="30" />
                    </filter>
                    <filter id="goals-glow" x="-60%" y="-60%" width="220%" height="220%">
                      <feGaussianBlur stdDeviation="10" />
                    </filter>
                  </defs>

                  {/* FOLD 1 — main lit face, top-right to lower-left */}
                  <path
                    d="M 1600 -200 C 1300 20 1050 200 820 390 C 590 580 370 720 0 890 L 0 2000 L 1600 2000 Z"
                    fill="url(#goals-r1)"
                  />
                  {/* FOLD 1 — valley shadow */}
                  <path
                    d="M 1430 -60 C 1130 170 890 350 670 530 C 450 710 240 830 -80 2000"
                    stroke="hsla(200,60%,5%,0.55)"
                    strokeWidth="100"
                    fill="none"
                    filter="url(#goals-shadow)"
                  />
                  {/* FOLD 1 — bright ridge highlight */}
                  <path
                    d="M 1430 -60 C 1130 170 890 350 670 530 C 450 710 240 830 -80 2000"
                    stroke="hsla(190,90%,78%,0.55)"
                    strokeWidth="1.5"
                    fill="none"
                  />
                  {/* FOLD 1 — soft glow halo */}
                  <path
                    d="M 1430 -60 C 1130 170 890 350 670 530 C 450 710 240 830 -80 2000"
                    stroke="hsla(195,85%,62%,0.26)"
                    strokeWidth="38"
                    fill="none"
                    filter="url(#goals-glow)"
                  />

                  {/* FOLD 2 — secondary ribbon face */}
                  <path
                    d="M 1600 160 C 1300 360 1050 510 820 660 C 590 810 370 890 0 2000 L 0 2000 L 1600 2000 Z"
                    fill="url(#goals-r2)"
                  />
                  {/* FOLD 2 — bright ridge highlight */}
                  <path
                    d="M 1430 220 C 1130 420 890 570 670 710 C 450 850 240 930 -80 2000"
                    stroke="hsla(200,85%,68%,0.30)"
                    strokeWidth="1.5"
                    fill="none"
                  />
                  {/* FOLD 2 — soft glow halo */}
                  <path
                    d="M 1430 220 C 1130 420 890 570 670 710 C 450 850 240 930 -80 2000"
                    stroke="hsla(195,85%,60%,0.16)"
                    strokeWidth="32"
                    fill="none"
                    filter="url(#goals-glow)"
                  />

                  {/* Upper-right corner fill accent */}
                  <path
                    d="M 1600 -350 C 1500 -180 1350 -70 1200 40 C 1050 150 950 230 820 340 L 1600 340 Z"
                    fill="url(#goals-r3)"
                  />
                </svg>
              </div>
            </div>
            <div className="max-w-5xl mx-auto px-3.5 pt-3 md:p-8 pb-10 max-md:pb-6 space-y-6 max-md:space-y-2.5">
            {/* 1. Header & Quick Actions */}
            <header className="flex items-center justify-between">
                <div>
                    <h1 className="text-5xl font-bold text-[var(--text-primary)] pb-2 max-md:pb-0 max-md:leading-7">
                        Goals
                    </h1>
                    <p className="text-sm max-md:text-xs text-[var(--text-tertiary)]">Design your ideal week.</p>
                </div>
                <div className="flex items-center gap-3">
                    {action}
                </div>
            </header>

            {children}
            </div>
        </div>
    );
}
