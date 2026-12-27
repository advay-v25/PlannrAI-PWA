import { RouteSkeleton } from '@/components/ui/handoff';
import { SettingsSkeleton } from './_components/sections';
import { SettingsFrame } from './_components/settings-frame';

export default function Loading() {
    return <SettingsFrame><RouteSkeleton what="your settings"><SettingsSkeleton /></RouteSkeleton></SettingsFrame>;
}
