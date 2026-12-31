import type { ReactNode } from 'react';

export function SettingsFrame({ children, status }: { children: ReactNode; status?: ReactNode }) {
    return (
        <div className="w-full min-h-full md:px-6">
            <div className="max-w-6xl mx-auto py-8 max-md:px-3.5 max-md:pt-3 max-md:pb-20">
                <div className="mb-8 max-md:mb-3.5">
                    <div className="flex items-baseline gap-3">
                        <h1 className="text-3xl font-bold tracking-tight max-md:leading-7 text-[var(--text-primary)]">Settings</h1>
                        {status}
                    </div>
                    <p className="text-[var(--text-tertiary)] mt-1 max-md:mt-0 max-md:text-xs">Manage your account, preferences, and AI engine.</p>
                </div>

                {children}
            </div>
        </div>
    );
}
