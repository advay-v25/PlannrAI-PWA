import { format } from 'date-fns';
import { dayInAddress } from '../day-in-address';

describe('a day in the address (Prompt 91 §6)', () => {
    it('is that day here, not in London', () => {
        expect(format(dayInAddress('2026-12-03')!, 'yyyy-MM-dd HH:mm')).toBe('2026-12-03 00:00');
    });

    it.each([null, undefined, '', 'today', '2026-13-01', '2026-02-30', '2026-12-03T10:00', '2026-1-2'])('%s is no day', text => {
        expect(dayInAddress(text)).toBeUndefined();
    });
});
