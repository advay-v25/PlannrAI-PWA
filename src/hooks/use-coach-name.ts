'use client';

import { getCoachName } from '@/lib/coach/coach-name';
import { useUserStore } from '@/stores';

/** The coach's name, from the one shared profile. No request of its own; Settings updates that profile on save. */
export const useCoachName = (): string => useUserStore(state => getCoachName(state.profile));
