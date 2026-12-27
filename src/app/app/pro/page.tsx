import { redirect } from 'next/navigation';
import { ProPlan } from '@/components/pro/pro-plan';
import { PRO_ENABLED } from '@/lib/featureFlags';

export default function ProPlanPage() {
    if (!PRO_ENABLED) redirect('/app');
    return <ProPlan />;
}
