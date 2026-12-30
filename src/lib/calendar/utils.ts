export function timeToMinutes(time: string): number {
    if (!time) return 0;
    const [hours, minutes] = time.split(':').map(Number);
    return (hours * 60) + (minutes || 0);
}

export function minutesToTime(totalMinutes: number): string {
    // Handle overflow/underflow around midnight
    const normalizedMinutes = ((totalMinutes % 1440) + 1440) % 1440;
    const hours = Math.floor(normalizedMinutes / 60);
    const minutes = normalizedMinutes % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

export function generateDateString(date: Date): string {
    return date.toISOString().split('T')[0];
}

/** How long a block takes. One that ends before it starts goes on after midnight. */
export function durationMinutes(block: { start_time?: string | null; end_time?: string | null }): number {
    const minutes = timeToMinutes(block.end_time || '00:00') - timeToMinutes(block.start_time || '00:00');
    return minutes < 0 ? minutes + 24 * 60 : minutes;
}
