import { useSyncExternalStore } from 'react';

const never = () => () => {};

/** False on the server and while the page takes over from it, true after. For what only the browser knows. */
export const useMounted = () => useSyncExternalStore(never, () => true, () => false);
