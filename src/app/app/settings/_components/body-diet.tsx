
import { ProfilePreferences } from '@/lib/types/settings';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useState } from 'react';
import { TypedInput } from './typed-input';

interface Props {
    preferences: ProfilePreferences;
    onChange: (patch: Partial<ProfilePreferences>) => void;
}

/** As the server takes it. */
const MOST_MINUTES = 180;
const isMinutes = (typed: string) => /^\d+$/.test(typed) && Number(typed) <= MOST_MINUTES;

export default function BodyDiet({ preferences, onChange }: Props) {
    const [minutes, setMinutes] = useState<string | null>(null);
    const isWrong = !!minutes && !isMinutes(minutes);
    return (
        <div className="space-y-6 max-md:space-y-2.5">
            <div className="space-y-1 max-md:space-y-0">
                <h2 className="text-lg font-semibold">Body & Nutrition</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-secondary)]">
                    Fueling your engine.
                </p>
            </div>

            <Card className="bg-[var(--glass-bg)] border-[var(--glass-border)]">
                <CardContent className="pt-6 max-md:pt-3.5 space-y-6 max-md:space-y-3">
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Diet Type</Label>
                        <Select
                            value={preferences.diet_type}
                            onValueChange={(v: string) => onChange({ diet_type: v as 'veg' | 'vegan' | 'eggetarian' | 'other' })}
                        >
                            <SelectTrigger className="bg-transparent"><SelectValue /></SelectTrigger>
                            <SelectContent className="max-md:right-0 max-md:max-w-[calc(100vw_-_3.5rem)]">
                                <SelectItem value="veg">Vegetarian</SelectItem>
                                <SelectItem value="vegan">Vegan</SelectItem>
                                <SelectItem value="eggetarian">Eggetarian</SelectItem>
                                <SelectItem value="other">Other/Omnivore</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Workout Style</Label>
                        <Select
                            value={preferences.workout_preference}
                            onValueChange={(v: string) => onChange({ workout_preference: v as 'gym' | 'sports' | 'walk' | 'mixed' })}
                        >
                            <SelectTrigger className="bg-transparent"><SelectValue /></SelectTrigger>
                            <SelectContent className="max-md:right-0 max-md:max-w-[calc(100vw_-_3.5rem)]">
                                <SelectItem value="gym">Gym / Resistance</SelectItem>
                                <SelectItem value="sports">Sports</SelectItem>
                                <SelectItem value="walk">Walking / Light</SelectItem>
                                <SelectItem value="mixed">Mixed</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                            <Label>Daily Minimum (Min)</Label>
                            <p id="daily-minimum-help" aria-live="polite" className={`text-xs ${isWrong ? 'text-[var(--color-error)]' : 'text-[var(--text-tertiary)]'}`}>
                                {isWrong ? `From 0 to ${MOST_MINUTES} minutes` : 'Non-negotiable movement'}
                            </p>
                        </div>
                        <TypedInput
                            type="number"
                            min={0}
                            max={MOST_MINUTES}
                            whileTyping
                            aria-label="Daily minimum in minutes"
                            aria-describedby="daily-minimum-help"
                            className="w-[80px] bg-transparent"
                            value={String(preferences.workout_min_per_day)}
                            isAllowed={isMinutes}
                            onTyped={setMinutes}
                            onCommit={typed => onChange({ workout_min_per_day: Number(typed) })}
                        />
                    </div>

                    <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                            <Label>Protected Block</Label>
                            <p className="text-xs text-[var(--text-tertiary)]">Scheduler never overrides workout</p>
                        </div>
                        <Switch
                            aria-label="Protected block"
                            checked={preferences.is_workout_protected}
                            onCheckedChange={(c: boolean) => onChange({ is_workout_protected: c })}
                        />
                    </div>

                    <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                            <Label>Two sport blocks a day</Label>
                            <p className="text-xs text-[var(--text-tertiary)]">For two sport goals. Off means one a day.</p>
                        </div>
                        <Switch
                            aria-label="Two sport blocks a day"
                            checked={!!preferences.two_body_blocks}
                            onCheckedChange={(c: boolean) => onChange({ two_body_blocks: c })}
                        />
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
