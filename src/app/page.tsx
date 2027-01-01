import Link from 'next/link';
import { Sparkles, Compass, ArrowRight, Shield, Heart, Brain, Target, Calendar, BarChart3, Zap } from 'lucide-react';
import { SciFiEarthBackground } from '@/components/ui/SciFiEarthBackground';
import { OrbitalScheduleEngine } from '@/components/ui/orbital-schedule-engine';
import { LogoMark } from '@/components/brand/logo-core';
import { Wordmark } from '@/components/brand/wordmark';
import { GetStarted } from '@/components/brand/get-started';
import { TAGLINE } from '@/lib/site';

/**
 * From the home screen this page is not for someone who is signed in. An installed app keeps the start it
 * was installed with, and that was here. Before anything is drawn, and only looking whether there is a
 * session: the server checks it on /app.
 */
const TO_THE_APP = `(function(){try{
var installed=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
if(installed&&/(?:^|; )sb-[^=]*-auth-token(?:\\.\\d+)?=./.test(document.cookie)){document.documentElement.classList.add('to-the-app');location.replace('/app');}
}catch(e){}})()`;

/**
 * The first screen opens too close and pulls back, once per visit. Set before anything is drawn, so that the finished page
 * is never seen first. Whatever someone does ends it, and so does the clock if it could not run. What was pressed is still
 * pressed when it has moved away from under the finger.
 */
const INTRO = `(function(){try{
var html=document.documentElement;
if(html.classList.contains('to-the-app')||sessionStorage.getItem('plannrai-intro')||location.hash)return;
sessionStorage.setItem('plannrai-intro','1');
html.classList.add('intro');
var on=['wheel','touchmove','pointerdown','keydown'];
function end(){html.classList.remove('intro');on.forEach(function(n){removeEventListener(n,end,true)});removeEventListener('scroll',scrolled,true);}
function scrolled(){if(scrollY>0)end();}
function pressed(e){var a=e.target.closest&&e.target.closest('a,button');if(!a)return;
function click(c){removeEventListener('click',click,true);if(!a.contains(c.target)){c.preventDefault();c.stopPropagation();a.click();}}
addEventListener('click',click,true);setTimeout(function(){removeEventListener('click',click,true)},900);}
addEventListener('pointerdown',function(e){if(html.classList.contains('intro')&&e.button===0)pressed(e);},{capture:true,once:true});
on.forEach(function(n){addEventListener(n,end,{capture:true,passive:true})});
addEventListener('scroll',scrolled,true);
addEventListener('animationend',function(e){if(e.animationName==='intro-page'||e.animationName==='intro-fade')end();},true);
setTimeout(function(){var a=document.querySelector('.intro .intro-page');if(a&&getComputedStyle(a).opacity==='0')end();},1500);
setTimeout(end,3500);
}catch(e){document.documentElement.classList.remove('intro');}})()`;

export default function LandingPage() {
  return (
    <div className="front-page dark min-h-screen relative font-sans text-white overflow-x-hidden selection:bg-purple-500/30">
      <script dangerouslySetInnerHTML={{ __html: TO_THE_APP }} />
      <script dangerouslySetInnerHTML={{ __html: INTRO }} />
      {/* Cinematic Sci-Fi Background */}
      <SciFiEarthBackground />

      {/* Hero Section — hard-capped to the viewport (h-[100dvh], not
          min-h-[100dvh]) so the CTA can never be pushed below the fold on
          short viewports (e.g. a 13" laptop's browser chrome eats a lot of
          vertical space). Header and the button block are shrink-0 (fixed,
          always fully shown); the orbital art in between is flex-1 with a
          low min-height floor so it's what absorbs the squeeze on short
          screens instead of the button. */}
      <section className="relative px-4 pt-[calc(env(safe-area-inset-top)+24px)] sm:pt-[calc(env(safe-area-inset-top)+min(64px,7.7dvh))] pb-[max(16px,env(safe-area-inset-bottom))] overflow-hidden flex flex-col h-[100dvh]">
        <div className="intro-page max-w-5xl mx-auto w-full flex flex-col flex-1 min-h-0 relative z-10">

          <header className="text-center shrink-0 mb-2 md:mb-[18px] mt-0 flex flex-col items-center relative z-30 pointer-events-none">
            <h1 data-part className="mb-4 md:mb-[33px]">
              <Wordmark className="w-[min(70vw,346px)] h-auto" />
            </h1>

            <p data-part className="text-lg sm:text-xl md:text-[22.5px] md:leading-[30px] text-white/80 font-medium mb-3 md:mb-2.5 max-md:text-balance max-w-3xl mx-auto tracking-tight">
              {TAGLINE}
            </p>

            <p data-part className="text-sm md:text-[15px] md:leading-[25px] text-[var(--text-secondary)] max-w-[620px] mx-auto leading-relaxed tracking-wide font-light hidden sm:block">
              Absorb mental chaos. See what matters today. Adapt to low-energy days.
              Protect your long-term goals without pressure or judgment.
            </p>
          </header>

          {/* Tactical Orbital Schedule Engine Centerpiece — flexible, low
              floor so it's the element that shrinks on short viewports */}
          <div className="relative flex-1 flex items-center justify-center min-h-[140px] z-10 pointer-events-none">
            <OrbitalScheduleEngine className="absolute w-[min(100vw,700px)] h-[min(100vw,700px)] md:w-[850px] md:h-[850px]" />
          </div>

          <div className="flex flex-col items-center justify-center w-full max-w-[428px] mx-auto shrink-0 mt-2 relative z-50">
            <div data-part className="w-full">
                <GetStarted className="w-full py-[14.5px] text-lg tracking-wide">
                Get Started Free
                <ArrowRight className="w-5 h-5 ml-2 opacity-70 group-hover:translate-x-1 transition-transform" />
                </GetStarted>
            </div>

            {/* Subtle scroll indicator — kept deliberately small (not the
                mt-12/h-16 it used to be) so it never competes with the
                button for space on short viewports; purely decorative. */}
            <div data-part className="flex flex-col items-center text-[var(--text-secondary)] opacity-50 hover:opacity-100 transition-opacity mt-2.5 pointer-events-auto">
              <span className="text-[10px] tracking-[0.3em] uppercase font-semibold mb-2">Discover</span>
              <div className="w-px h-6 bg-gradient-to-b from-white/40 to-transparent" />
            </div>
          </div>

        </div>
      </section>

      {/* Core Promise - Premium Banner */}
      <section className="relative px-4 py-32 overflow-hidden border-y border-white/[0.02] bg-white/[0.01]">
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-purple-900/5 to-transparent backdrop-blur-[2px]" />
        <div className="max-w-4xl mx-auto text-center relative z-10">
          <p data-part className="text-3xl md:text-5xl font-light leading-tight tracking-tight text-white/90">
            <span className="text-purple-400 font-serif mr-4 opacity-40">&ldquo;</span>
            I am not alone, I am not failing, and I can still move forward.
            <span className="text-purple-400 font-serif ml-4 opacity-40">&rdquo;</span>
          </p>
          <p data-part className="mt-10 text-xs tracking-[0.3em] text-[var(--text-muted)] uppercase font-semibold">
            What you should feel after every interaction
          </p>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="px-4 py-32 relative">
        <div className="max-w-6xl mx-auto relative z-10">
          <div className="text-center mb-24">
            <h2 data-part className="text-4xl md:text-5xl lg:text-6xl font-extrabold mb-6 tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-white to-white/60">
              A Chief of Staff for Your Life
            </h2>
            <p data-part className="text-lg md:text-xl text-[var(--text-secondary)] max-w-3xl mx-auto font-light leading-relaxed tracking-wide">
              PlannrAI sees the full context, tracks reality honestly, anticipates friction,
              and suggests strategies — but never takes control.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8 lg:gap-12">
            <FeatureCard
              icon={<Target className="w-6 h-6" />}
              title="Command Center"
              description="A centralized inbox and mission control for your life. Quick capture tasks, track goals, and see your real-time progress."
              color="from-[var(--color-primary)] to-[var(--color-primary-soft)]"
            />
            <FeatureCard
              icon={<Calendar className="w-6 h-6" />}
              title="Reality Calendar"
              description="A fluid, drag-and-drop schedule that tracks what actually happens. Features auto-scheduling and real-time conflict resolution."
              color="from-[var(--color-mind)] to-[var(--color-mind-glow)]"
            />
            <FeatureCard
              icon={<Compass className="w-6 h-6" />}
              title="AI Coach (Donna)"
              description="Your proactive Chief of Staff. Get strategic advice, context-aware suggestions, and conflict resolution without the guilt."
              color="from-[var(--color-body)] to-[var(--color-body-glow)]"
            />
            <FeatureCard
              icon={<BarChart3 className="w-6 h-6" />}
              title="Insights & Review"
              description="Outcome-based analytics and weekly reviews. See patterns, accept suggestions, and adapt your strategies effortlessly."
              color="from-[var(--color-craft)] to-[var(--color-craft-glow)]"
            />
            <FeatureCard
              icon={<Heart className="w-6 h-6" />}
              title="Pillar Balance"
              description="Monitor your Mind, Body, and Craft. Achieve harmony instead of just checking off endless productivity boxes."
              color="from-[var(--color-anchor)] to-[var(--color-anchor-glow)]"
            />
            <FeatureCard
              icon={<Shield className="w-6 h-6" />}
              title="Adaptive Systems"
              description="Built on behavioral psychology. Signal low energy to instantly reduce expectations and protect your momentum."
              color="from-[var(--color-routine)] to-[var(--color-routine-glow)]"
            />
          </div>
        </div>
      </section>

      {/* Guarantees */}
      <section className="px-4 py-32 relative overflow-hidden">
        <div className="absolute inset-0 bg-white/[0.01] backdrop-blur-3xl border-t border-white/[0.02]" />
        <div className="max-w-6xl mx-auto relative z-10">
          <h2 data-part className="text-4xl md:text-5xl font-extrabold text-center mb-20 tracking-tighter text-white/90">
            The Protocol
          </h2>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-8">
            <GuaranteeCard icon={<Shield className="w-5 h-5" />} text="Never shame or punish" />
            <GuaranteeCard icon={<Shield className="w-5 h-5" />} text="Never assume consistency" />
            <GuaranteeCard icon={<Shield className="w-5 h-5" />} text="Never act without permission" />
            <GuaranteeCard icon={<Zap className="w-5 h-5" />} text="Always offer a next best move" />
            <GuaranteeCard icon={<Heart className="w-5 h-5" />} text="Adapt to low-energy days" />
            <GuaranteeCard icon={<Sparkles className="w-5 h-5" />} text="Celebrate progress honestly" />
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-4 py-40 relative">
        {/* Glow behind CTA - Removed expensive blur-[120px] filter in favor of hardware-friendly radial gradient */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[80vw] h-[80vw] max-w-[600px] max-h-[600px] bg-[radial-gradient(circle,rgba(147,51,234,0.15)_0%,transparent_60%)] rounded-full pointer-events-none" />
        
        <div data-part className="max-w-3xl mx-auto text-center relative z-10 p-12 md:p-16 rounded-[3rem] bg-white/[0.02] border border-white/[0.05] backdrop-blur-2xl shadow-2xl">
          <h2 className="text-4xl md:text-5xl font-extrabold mb-6 tracking-tighter text-white">
            Ready to feel supported?
          </h2>
          <p className="text-lg md:text-xl text-[var(--text-secondary)] mb-10 font-light tracking-wide max-w-xl mx-auto">
            No credit card. No complicated setup. Just an intelligent companion that has your back.
          </p>
          <div className="flex justify-center">
            <GetStarted className="px-10 text-lg">
              Initialize PlannrAI
              <ArrowRight className="w-5 h-5 ml-2 opacity-70" />
            </GetStarted>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer data-part className="px-4 py-10 border-t border-white/10 relative z-10 bg-black/40 backdrop-blur-lg">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex flex-col items-center md:items-start gap-2">
            <div className="flex items-center gap-2">
              <LogoMark className="h-5" />
              <span className="font-bold tracking-wide text-white">PlannrAI</span>
            </div>
            <p className="text-sm text-[var(--text-muted)]">
              Your data is private. Always.
            </p>
          </div>
          
          <div className="flex gap-8 text-sm text-[var(--text-muted)] font-medium">
            <Link href="/legal/terms" className="hover:text-white transition-colors">
              Terms & Conditions
            </Link>
            <Link href="/legal/privacy" className="hover:text-white transition-colors">
              Privacy Policy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
  color
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  color: string;
}) {
  return (
    <div data-part className="p-8 md:p-10 rounded-[2rem] bg-white/[0.02] backdrop-blur-2xl border border-white/[0.05] hover:border-white/[0.1] hover:bg-white/[0.04] transition-all duration-500 relative overflow-hidden group">
      {/* Dynamic gradient background on hover */}
      <div className={`absolute inset-0 bg-gradient-to-br ${color} opacity-0 group-hover:opacity-[0.03] transition-opacity duration-700`} />
      
      {/* Glass reflection */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-700" />
      
      <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-8 bg-white/[0.05] border border-white/[0.05] group-hover:scale-110 transition-transform duration-500 relative z-10`}>
        <div className="text-white/80 group-hover:text-white drop-shadow-md z-10 transition-colors">
          {icon}
        </div>
      </div>
      
      <h3 className="font-semibold text-xl mb-3 text-white/90 tracking-wide relative z-10">{title}</h3>
      <p className="text-[var(--text-secondary)] leading-relaxed font-light relative z-10">{description}</p>
    </div>
  );
}

function GuaranteeCard({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-5 p-6 rounded-3xl bg-white/[0.02] border border-white/[0.05] hover:border-white/[0.1] hover:bg-white/[0.04] transition-all duration-500 group">
      <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-white/[0.05] text-[var(--text-secondary)] group-hover:text-white group-hover:bg-white/[0.1] transition-all duration-500 group-hover:scale-110 border border-white/[0.05] flex-shrink-0">
        {icon}
      </div>
      <span className="font-medium text-[var(--text-secondary)] group-hover:text-white/90 transition-colors tracking-wide">{text}</span>
    </div>
  );
}
