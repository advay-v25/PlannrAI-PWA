import { useSyncExternalStore } from 'react';

/** Below `md`, where the app has its phone layout. */
const PHONE = '(width < 48rem)';

const subscribe = (onChange: () => void) => {
    const query = window.matchMedia(PHONE);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
};

/** For what CSS alone cannot do, such as sizes that are calculated with. False on the server. */
export const useIsPhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
