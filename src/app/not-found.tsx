import Link from 'next/link';
import { mainAction, PageMessage } from '@/components/brand/page-message';

export default function NotFound() {
    return (
        <PageMessage title="This page does not exist." className="min-h-visible bg-[var(--color-bg-primary)]">
            <Link href="/app" className={mainAction}>Go to Home</Link>
        </PageMessage>
    );
}
