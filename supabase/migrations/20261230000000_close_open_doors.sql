-- Prompt 100 section 5. Closes what anyone with the public key of the app could reach.
--
-- NOT APPLIED YET. Paste it into Supabase > SQL Editor and press Run. It can be run twice, skips
-- what does not exist, and removes no data.
--
-- The order of publishing the app and running this does not matter. The app that is published now
-- still calls check_rate_limit for four routes; when that is refused it lets the request through
-- (src/lib/rate-limit.ts), and those routes have a second limit. The new version does not call it.

-- 1. rate_limits had no row protection, and its keys contain user ids. No policies: only the
--    service role, which passes row protection, has any business here.
DO $$
BEGIN
    IF to_regclass('public.rate_limits') IS NOT NULL THEN
        ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON TABLE public.rate_limits FROM PUBLIC, anon, authenticated;
    END IF;
END $$;

-- 2. These run with full rights, and anyone could call them, also about somebody else. No trigger,
--    function or policy in the migrations calls them. Found by name, so every version of them is meant.
DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind = 'f'
          AND p.proname IN ('check_rate_limit', 'check_auth_attempt', 'cleanup_old_audit_logs', 'update_streak', 'increment_actions_taken')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END LOOP;
END $$;

-- 3. A function with full rights looks its tables up where the caller says, unless it is told where.
--    These are all such functions in the migrations. They only use tables in public and functions
--    that Postgres itself has, so nothing changes in what they do.
DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosecdef
          AND p.proname IN ('handle_new_user', 'expand_commitment_to_blocks', 'check_rate_limit', 'check_auth_attempt',
                            'cleanup_old_audit_logs', 'update_streak', 'increment_actions_taken')
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', f);
    END LOOP;
END $$;

-- 4. To see that it worked, run these two after it. Both should come back with no rows. If b) names
--    a function, it was made by hand and is not in the migrations: look at it before changing it.
--
--    a) Who can still reach what was closed:
--    SELECT p.oid::regprocedure AS what, r.rolname AS who
--      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--      CROSS JOIN pg_roles r
--     WHERE n.nspname = 'public' AND r.rolname IN ('anon', 'authenticated')
--       AND p.proname IN ('check_rate_limit', 'check_auth_attempt', 'cleanup_old_audit_logs', 'update_streak', 'increment_actions_taken')
--       AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
--    UNION ALL
--    SELECT NULL, 'rate_limits has no row protection'
--      FROM pg_class WHERE oid = to_regclass('public.rate_limits') AND NOT relrowsecurity;
--
--    b) Functions with full rights and no fixed search_path:
--    SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--     WHERE n.nspname = 'public' AND p.prosecdef
--       AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}'::text[])) c WHERE c LIKE 'search_path=%');
