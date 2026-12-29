import { renderToString } from 'react-dom/server';
import AppError from '@/app/app/error';
import RootError from '@/app/error';
import GlobalError from '@/app/global-error';
import NotFound from '@/app/not-found';
import { ErrorBoundary } from '@/components/error-boundary';

const error = Object.assign(new Error('relation "schedule_blocks" does not exist'), { digest: 'abc123' });

describe('a page that broke, and one that is not there (Prompt 91 §7)', () => {
    it.each([['in the app', AppError], ['outside it', RootError], ['around everything', GlobalError]])('%s: a way on, and nothing technical', (_, Page) => {
        const html = renderToString(<Page error={error} unstable_retry={() => {}} />);
        expect(html).toContain('Something went wrong');
        expect(html).toContain('Try again');
        expect(html).toMatch(/<a href="\/app"[^>]*>Go to Home/);
        expect(html).not.toMatch(/schedule_blocks|abc123/);
    });

    it('a wrong address says so, with a way home', () => {
        const html = renderToString(<NotFound />);
        expect(html).toContain('This page does not exist.');
        expect(html).toMatch(/href="\/app"/);
        expect(html).toContain('data-logo');
    });

    it('what is around the app does not show the message either', () => {
        const boundary = new ErrorBoundary({ children: null });
        boundary.state = ErrorBoundary.getDerivedStateFromError();
        const html = renderToString(<>{boundary.render()}</>);
        expect(html).toContain('Something went wrong');
        expect(html).not.toContain('schedule_blocks');
    });
});
