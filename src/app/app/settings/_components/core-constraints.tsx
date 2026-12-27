
import { ProfilePreferences } from '@/lib/types/settings';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { CHRONOTYPE_ARCHETYPES } from '@/lib/chronotype';
import { withCurrent } from '@/lib/shown-preferences';

interface Props {
    preferences: ProfilePreferences;
    onChange: (patch: Partial<ProfilePreferences>) => void;
}

const showMeal = (preferences: ProfilePreferences, meal: 'breakfast' | 'lunch' | 'dinner') => {
    if (preferences.meals_per_day === 3) return true;
    // two_meals_selection values are literally "<meal>_<meal>", so a substring
    // check against each fixed meal name works — no need to split/parse.
    return (preferences.two_meals_selection ?? 'breakfast_dinner').includes(meal);
};

function NumberChoice({ value, choices, unit = 'min', onChange }: { value: number; choices: [number, string][]; unit?: string; onChange: (n: number) => void }) {
    return (
        <Select
            value={String(value)}
            // The one that is set may not be on the list, and then it cannot be saved again
            onValueChange={v => { if (Number(v) !== value) onChange(Number(v)); }}
        >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent className="max-md:right-0 max-md:max-w-[calc(100vw_-_3.5rem)]">
                {withCurrent(choices, value, unit).map(([n, label]) => (
                    <SelectItem key={n} value={String(n)}>{label}</SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

export default function CoreConstraints({ preferences, onChange }: Props) {
    return (
        <div className="space-y-6 max-md:space-y-2.5">
            <div className="space-y-1 max-md:space-y-0">
                <h2 className="text-lg font-semibold">Core Constraints</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-secondary)]">
                    These hard limits define the boundaries of your day. Changing them impacts your entire schedule.
                </p>
            </div>

            <Card className="bg-[var(--glass-bg)] border-[var(--glass-border)]">
                <CardHeader>
                    <CardTitle className="text-base">Sleep & Recovery</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6 max-md:gap-3">
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Wake Time</Label>
                        <Input
                            type="time"
                            value={preferences.wake_time}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({ wake_time: e.target.value })}
                            className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                        />
                    </div>
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Sleep Start</Label>
                        <Input
                            type="time"
                            value={preferences.sleep_start}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({ sleep_start: e.target.value })}
                            className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                        />
                    </div>
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Archetype</Label>
                        <Select
                            value={preferences.chronotype || 'bear'}
                            onValueChange={(v: string) => onChange({ chronotype: v as 'lark' | 'bear' | 'owl' | 'wolf' })}
                        >
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent className="max-md:right-0 max-md:max-w-[calc(100vw_-_3.5rem)]">
                                {CHRONOTYPE_ARCHETYPES.map(opt => (
                                    <SelectItem key={opt.id} value={opt.id}>{opt.label} — {opt.hint}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Wind Down (Minutes)</Label>
                        <NumberChoice
                            value={preferences.wind_down_min}
                            choices={[[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 hour']]}
                            onChange={n => onChange({ wind_down_min: n })}
                        />
                    </div>
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Morning Routine Buffer (Minutes)</Label>
                        <NumberChoice
                            value={preferences.morning_routine_min}
                            choices={[[0, 'None'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '60 min']]}
                            onChange={n => onChange({ morning_routine_min: n })}
                        />
                    </div>
                    {showMeal(preferences, 'breakfast') && (
                        <div className="space-y-2 max-md:space-y-1 col-span-1 md:col-span-2">
                            <Label>Breakfast Window</Label>
                            <div className="flex items-center gap-3">
                                <div className="flex-1">
                                    <label className="text-xs text-[var(--text-tertiary)] block mb-1">Start</label>
                                    <Input
                                        type="time"
                                        value={preferences.meal_windows?.breakfast?.start || '07:00'}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({
                                            meal_windows: {
                                                ...preferences.meal_windows,
                                                breakfast: { start: e.target.value, end: preferences.meal_windows?.breakfast?.end || '10:00' }
                                            }
                                        })}
                                        className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                                    />
                                </div>
                                <div className="flex-1">
                                    <label className="text-xs text-[var(--text-tertiary)] block mb-1">End</label>
                                    <Input
                                        type="time"
                                        value={preferences.meal_windows?.breakfast?.end || '10:00'}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({
                                            meal_windows: {
                                                ...preferences.meal_windows,
                                                breakfast: { start: preferences.meal_windows?.breakfast?.start || '07:00', end: e.target.value }
                                            }
                                        })}
                                        className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                    {showMeal(preferences, 'lunch') && (
                        <div className="space-y-2 max-md:space-y-1 col-span-1 md:col-span-2">
                            <Label>Lunch Window</Label>
                            <div className="flex items-center gap-3">
                                <div className="flex-1">
                                    <label className="text-xs text-[var(--text-tertiary)] block mb-1">Start</label>
                                    <Input
                                        type="time"
                                        value={preferences.meal_windows?.lunch?.start || '12:00'}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({
                                            meal_windows: {
                                                ...preferences.meal_windows,
                                                lunch: { start: e.target.value, end: preferences.meal_windows?.lunch?.end || '15:00' }
                                            }
                                        })}
                                        className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                                    />
                                </div>
                                <div className="flex-1">
                                    <label className="text-xs text-[var(--text-tertiary)] block mb-1">End</label>
                                    <Input
                                        type="time"
                                        value={preferences.meal_windows?.lunch?.end || '15:00'}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({
                                            meal_windows: {
                                                ...preferences.meal_windows,
                                                lunch: { start: preferences.meal_windows?.lunch?.start || '12:00', end: e.target.value }
                                            }
                                        })}
                                        className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                    {showMeal(preferences, 'dinner') && (
                        <div className="space-y-2 max-md:space-y-1 col-span-1 md:col-span-2">
                            <Label>Dinner Window</Label>
                            <div className="flex items-center gap-3">
                                <div className="flex-1">
                                    <label className="text-xs text-[var(--text-tertiary)] block mb-1">Start</label>
                                    <Input
                                        type="time"
                                        value={preferences.meal_windows?.dinner?.start || '20:00'}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({
                                            meal_windows: {
                                                ...preferences.meal_windows,
                                                dinner: { start: e.target.value, end: preferences.meal_windows?.dinner?.end || '21:30' }
                                            }
                                        })}
                                        className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                                    />
                                </div>
                                <div className="flex-1">
                                    <label className="text-xs text-[var(--text-tertiary)] block mb-1">End</label>
                                    <Input
                                        type="time"
                                        value={preferences.meal_windows?.dinner?.end || '21:30'}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({
                                            meal_windows: {
                                                ...preferences.meal_windows,
                                                dinner: { start: preferences.meal_windows?.dinner?.start || '20:00', end: e.target.value }
                                            }
                                        })}
                                        className="w-full bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-md px-3 py-2 text-sm"
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card className="bg-[var(--glass-bg)] border-[var(--glass-border)]">
                <CardHeader>
                    <CardTitle className="text-base">Structure</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6 max-md:gap-3">
                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Meals per Day</Label>
                        <NumberChoice
                            value={preferences.meals_per_day}
                            choices={[[2, '2 Meals'], [3, '3 Meals']]}
                            unit={preferences.meals_per_day as number === 1 ? 'Meal' : 'Meals'}
                            onChange={n => onChange({
                                meals_per_day: n as 2 | 3,
                                ...(n === 2 && !preferences.two_meals_selection
                                    ? { two_meals_selection: 'breakfast_dinner' as const }
                                    : {})
                            })}
                        />
                    </div>

                    {preferences.meals_per_day === 2 && (
                        <div className="space-y-2">
                            <Label>Which Two Meals?</Label>
                            <div className="flex gap-2">
                                {([
                                    { id: 'breakfast_lunch', label: 'Breakfast + Lunch' },
                                    { id: 'lunch_dinner', label: 'Lunch + Dinner' },
                                    { id: 'breakfast_dinner', label: 'Breakfast + Dinner' },
                                ] as const).map(opt => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => onChange({ two_meals_selection: opt.id })}
                                        className={`flex-1 py-2 px-2 max-md:px-1 max-md:min-h-11 rounded-md text-xs font-semibold text-center transition-colors border ${
                                            (preferences.two_meals_selection ?? 'breakfast_dinner') === opt.id
                                                ? 'bg-[var(--color-primary)] text-white border-transparent'
                                                : 'bg-[var(--color-bg-primary)] text-[var(--text-secondary)] border-[var(--glass-border)] hover:bg-[var(--glass-bg-hover)]'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                        <Label>Buffer Blocks</Label>
                        <NumberChoice
                            value={preferences.buffer_min}
                            choices={[[5, '5 min'], [10, '10 min'], [15, '15 min']]}
                            onChange={n => onChange({ buffer_min: n as 5 | 10 | 15 })}
                        />
                    </div>

                    <div className="space-y-2 max-md:space-y-0">
                        <div className="flex items-center justify-between mb-2 max-md:mb-0">
                            <Label>Weekend Work</Label>
                            <Switch
                                checked={preferences.allow_weekend_work}
                                onCheckedChange={(c: boolean) => onChange({ allow_weekend_work: c, weekend_intensity: c ? 'light' : 'off' })}
                            />
                        </div>
                        <p className="text-xs text-[var(--text-tertiary)]">Allow scheduling tasks on Sat/Sun</p>
                    </div>

                    {preferences.allow_weekend_work && (
                        <div className="space-y-2 max-md:space-y-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] max-md:items-center max-md:gap-x-3">
                            <Label>Weekend Intensity</Label>
                            <Select
                                value={preferences.weekend_intensity}
                                onValueChange={(v: string) => onChange({ weekend_intensity: v as 'light' | 'normal' })}
                            >
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent className="max-md:right-0 max-md:max-w-[calc(100vw_-_3.5rem)]">
                                    <SelectItem value="light">Light Mode</SelectItem>
                                    <SelectItem value="normal">Full Speed</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
