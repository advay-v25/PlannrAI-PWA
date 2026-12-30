
import { ProfilePreferences } from '@/lib/types/settings';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
    const coachName = preferences.coach_name ?? '';
    const isInvalid = !!coachName.trim() && !cleanCoachName(coachName);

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
                                onClick={() => onChange({ coach_name: '' })}
                                className="text-xs text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
                            >
                                Reset to {DEFAULT_COACH_NAME}
                            </button>
                        )}
                    </div>
                    <Input
                        id="coach-name"
                        value={coachName}
                        onChange={e => onChange({ coach_name: e.target.value })}
                        placeholder={DEFAULT_COACH_NAME}
                        maxLength={COACH_NAME_MAX}
                        autoComplete="off"
                        aria-invalid={isInvalid}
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

                    <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                            <Label>Ask Before Changing</Label>
                            <p className="text-xs text-[var(--text-tertiary)]">Require confirmation for schedule edits</p>
                        </div>
                        <Switch
                            aria-label="Ask before changing"
                            checked={preferences.ask_before_changes}
                            onCheckedChange={(c: boolean) => onChange({ ask_before_changes: c })}
                        />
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
