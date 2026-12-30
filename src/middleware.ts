import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { couldNotAsk, hasSession } from '@/lib/supabase/outage';

export async function middleware(request: NextRequest) {
    try {
        let supabaseResponse = NextResponse.next({
            request,
        });

        const supabase = createServerClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
            {
                cookies: {
                    getAll() {
                        return request.cookies.getAll();
                    },
                    setAll(cookiesToSet) {
                        cookiesToSet.forEach(({ name, value, options }) => {
                            // Next.js request.cookies.set doesn't support options directly, but response does.
                            // However, we still apply it to request for consistency in the current request lifecycle.
                            request.cookies.set({ name, value, ...options });
                        });
                        supabaseResponse = NextResponse.next({
                            request,
                        });
                        cookiesToSet.forEach(({ name, value, options }) =>
                            supabaseResponse.cookies.set({ name, value, ...options })
                        );
                    },
                },
            }
        );

        /** A renewed session can be used once: an answer that leaves its cookies behind signs them out later. */
        const withCookies = (response: NextResponse) => {
            supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
            return response;
        };
        const goTo = (path: string) => {
            const url = request.nextUrl.clone();
            url.pathname = path;
            return withCookies(NextResponse.redirect(url));
        };

        // Refresh session if expired
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        // The page says "could not load, try again" by itself. Sending them to /login would say they are signed out.
        const unsure = !user && couldNotAsk(authError) && hasSession(request.cookies.getAll());

        const { pathname } = request.nextUrl;
        
        // CSRF Token Generation (Must happen before early returns to support soft navigations)
        const csrfCookie = request.cookies.get('csrf_token');
        if (!csrfCookie) {
            const token = crypto.randomUUID();
            supabaseResponse.cookies.set('csrf_token', token, {
                httpOnly: false, // JS needs to read this for Double Submit
                path: '/',
                sameSite: 'lax',
                secure: process.env.NODE_ENV === 'production',
            });
        }

        // Feature flag guard for preview features
        if ((pathname.startsWith('/api/habit-stack/') || pathname === '/api/habit-stack') || pathname.startsWith('/api/goals/plan') || pathname.startsWith('/api/goals/strategy') || pathname.startsWith('/api/goals/generate-strategy') || pathname.startsWith('/api/goals/auto-schedule')) {
            const isPreviewEnabled = process.env.NEXT_PUBLIC_IS_PREVIEW_BUILD === 'true' || process.env.NODE_ENV !== 'production';
            if (!isPreviewEnabled) {
                return withCookies(new NextResponse(JSON.stringify({ ok: false, error: 'Feature disabled in production' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
            }
        }

        // Ignore static files and other api routes for this main auth guard
        if (
            pathname.startsWith('/_next') ||
            pathname.startsWith('/api') ||
            pathname.match(/\.(ico|png|jpg|jpeg|svg|css|js)$/)
        ) {
            return supabaseResponse;
        }

        // App routes protection
        const isAppRoute = pathname.startsWith('/app');
        const isOnboardingRoute = pathname.startsWith('/onboarding');
        const isSetPasswordRoute = pathname.startsWith('/set-password');
        const isAuthRoute = pathname.startsWith('/login') || pathname.startsWith('/auth');
        
        // Redirect unauthenticated users from protected routes
        if (!user && !unsure && (isAppRoute || isOnboardingRoute || isSetPasswordRoute)) return goTo('/login');

        // If authenticated
        if (user) {
            const { data: profile, error } = await supabase
                .from('profiles')
                .select('onboarding_complete')
                .eq('id', user.id)
                .maybeSingle();

            // Only a row that was really read, or none at all, says they are new. Going through
            // onboarding again would plan their week again.
            const isNew = !error && profile?.onboarding_complete !== true;

            if (isNew && isAppRoute) return goTo('/onboarding');

            // Redirect authenticated users away from login pages
            if (isAuthRoute) return goTo(isNew ? '/onboarding' : '/app');
        }

        return supabaseResponse;
    } catch (e) {
        console.error('[Middleware Error]:', e);
        return new NextResponse('Internal Server Error from middleware catch', { status: 500 });
    }
}

export const config = {
    matcher: [
        /*
         * Match all request paths except for the ones starting with:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         * Feel free to modify this pattern to include more paths.
         */
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
};
