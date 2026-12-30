import { HomeOutline } from '@/components/home/home-outline';
import { RouteSkeleton } from '@/components/ui/handoff';

/** When the app is opened the logo lies over this: src/components/brand/logo-layer.tsx. */
export default function Loading() {
    return <RouteSkeleton what="your day"><HomeOutline /></RouteSkeleton>;
}
