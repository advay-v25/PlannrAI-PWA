'use client';

export interface HomeLayoutProps {
    header: React.ReactNode;
    commandCenter: React.ReactNode;
    energyCheckin?: React.ReactNode;
    dashboardCards?: React.ReactNode;
    timeline: React.ReactNode;
    insights: React.ReactNode;
}

export function HomeLayout({
    header,
    commandCenter,
    energyCheckin,
    dashboardCards,
    timeline,
    insights
}: HomeLayoutProps) {
    return (
        <div className="mx-auto max-w-4xl px-3.5 md:px-8 py-2.5 md:py-10 space-y-2.5 md:space-y-12 pb-20 md:pb-32">
            {/* Header */}
            <header data-land>
                {header}
            </header>

            {/* Section 1: Command Center Hero (70% viewport height handled by component min-h) */}
            <section data-land className="w-full relative">
                {commandCenter}
            </section>

            {/* Section 1.5: Energy Check-in (promoted out of the System Insights dropdown) */}
            {energyCheckin && (
                <section data-land className="w-full">
                    {energyCheckin}
                </section>
            )}

            {/* Section 1.75: Dashboard Cards (Goals, AI Insights, Focus) */}
            {dashboardCards && (
                <section data-land className="w-full">
                    {dashboardCards}
                </section>
            )}

            {/* Section 2: Timeline */}
            <section data-land className="w-full max-md:pt-1">
                {timeline}
            </section>

            {/* Section 3: Insights & Utilities */}
            <section data-land className="w-full">
                {insights}
            </section>
        </div>
    );
}
