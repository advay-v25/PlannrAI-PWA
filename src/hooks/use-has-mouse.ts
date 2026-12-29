import { useSyncExternalStore } from 'react';

/** Wide enough for the sidebar, and a real mouse: not a finger, also when that is reported as one. */
const MOUSE = '(min-width: 768px) and (hover: hover) and (pointer: fine)';

const subscribe = (onChange: () => void) => {
    const query = window.matchMedia(MOUSE);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
};

/** False on the server. */
export const useHasMouse = () => useSyncExternalStore(subscribe, () => window.matchMedia(MOUSE).matches, () => false);
