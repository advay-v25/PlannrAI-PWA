'use client';

import { TRAVEL_TIME_OPTIONS, formatTravelOption } from '@/lib/calendar/travel';

export { mirrorTravel } from '@/lib/calendar/travel';

/**
 * Native <select> on purpose: iOS renders it as the scrolling wheel picker,
 * desktop as a plain dropdown — no custom wheel component needed.
 */
export function TravelTimeSelect({
    id,
    value,
    onChange,
    className,
}: {
    id?: string;
    value: number;
    onChange: (mins: number) => void;
    className?: string;
}) {
    return (
        <select
            id={id}
            value={value}
            onChange={e => onChange(Number(e.target.value))}
            className={className}
        >
            {TRAVEL_TIME_OPTIONS.map(m => (
                <option key={m} value={m}>{formatTravelOption(m)}</option>
            ))}
        </select>
    );
}

