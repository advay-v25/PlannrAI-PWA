
import { ProfilePreferences } from '@/lib/types/settings';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { useState } from 'react';
import { TypedInput } from './typed-input';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { cleanCoachName, COACH_NAME_HELP, COACH_NAME_MAX, DEFAULT_COACH_NAME } from '@/lib/coach/coach-name';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';

interface Props {
    preferences: ProfilePreferences;
    onChange: (patch: Partial<ProfilePreferences>) => void;
}

export default function AIControls({ preferences, onChange }: Props) {
    const saved = preferences.coach_name ?? '';
    const [typed, setTyped] = useState<string | null>(null);
    const [resets, setResets] = useState(0);
    const coachName = typed ?? saved;
    /** Empty is allowed: that is the name she has by herself. */
    const isName = (name: string) => !name.trim() || !!cleanCoachName(name);
    const isInvalid = !isName(coachName);

    return (
        <div className="space-y-6 max-md:space-y-2.5">
            <div className="space-y-1 max-md:space-y-0">
                <h2 className="text-lg font-semibold">Intelligence</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-secondary)]">
                    Calibrate how proactive the AI is in managing your life.
                </p>
            </div>

            <Card className="bg-[var(--glass-bg)] border-[var(--glass-border)]">
                <CardContent className="pt-6 max-md:pt-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="coach-name">Coach&apos;s name</Label>
                        {coachName.trim() && coachName.trim() !== DEFAULT_COACH_NAME && (
                            <button
                                type="button"
                                onClick={() => {
                                    setTyped(null);
                                    setResets(n => n + 1);
                                    onChange({ coach_name: '' });
                                }}
                                className="text-xs text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
                            >
                                Reset to {DEFAULT_COACH_NAME}
                            </button>
                        )}
                    </div>
                    <TypedInput
                        key={resets}
                        id="coach-name"
                        value={saved}
                        isAllowed={isName}
                        onTyped={setTyped}
                        onCommit={coach_name => onChange({ coach_name })}
                        placeholder={DEFAULT_COACH_NAME}
                        maxLength={COACH_NAME_MAX}
                        autoComplete="off"
                        aria-describedby="coach-name-help"
                    />
                    <p id="coach-name-help" aria-live="polite" className={`text-xs ${isInvalid ? 'text-[var(--color-error)]' : 'text-[var(--text-tertiary)]'}`}>
                        {isInvalid ? COACH_NAME_HELP : 'What your coach is called in chat.'}
                    </p>
                </CardContent>
            </Card>

            <Card className="bg-[var(--glass-bg)] border-[var(--glass-border)]">
                <CardHeader>
                    <CardTitle className="text-base">Proactivity</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6 max-md:space-y-3.5">
                    <div className="space-y-4 max-md:space-y-2">
                        <div className="flex justify-between">
                            <Label>Proactive Level</Label>
                            <span className="text-xs font-mono text-[var(--color-primary)] uppercase">{preferences.proactive_level}</span>
                        </div>
                        {/* Mock Slider using Select for simplicity if Slider component has complex props */}
                        <Select
                            value={preferences.proactive_level}
                            onValueChange={(v: string) => onChange({ proactive_level: v as 'off' | 'low' | 'standard' })}
                        >
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent className="max-md:right-0 max-md:max-w-[calc(100vw_-_3.5rem)]">
                                <SelectItem value="off">Off (Passive)</SelectItem>
                                <SelectItem value="low">Low (Suggestions only)</SelectItem>
                                <SelectItem value="standard">Standard (Full Assistant)</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </CardContent>
            </Card>

            <Card className="bg-[var(--glass-bg)] border-[var(--glass-border)]">
                <CardHeader>
                    <CardTitle className="text-base">Energy Overrides</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 max-md:space-y-3.5">
                    <div className="flex items-center justify-between">
                        <Label>Low Energy Mode</Label>
                        <Switch
                            aria-label="Low energy mode"
                            checked={preferences.low_energy_mode}
                            onCheckedChange={(c) => onChange({ low_energy_mode: c })}
                        />
                    </div>
                    <div className="flex items-center justify-between">
                        <Label>Overwhelm Mode</Label>
                        <Switch
                            aria-label="Overwhelm mode"
                            checked={preferences.overwhelm_mode}
                            onCheckedChange={(c) => onChange({ overwhelm_mode: c })}
                        />
                    </div>
                </CardContent>
            </Card>

        </div>
    );
}
