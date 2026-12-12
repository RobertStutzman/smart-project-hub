BEGIN;

-- Keep private answer keys and wildcard roles server-only as well as RLS-protected.
REVOKE ALL PRIVILEGES ON TABLE public.room_secrets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.room_secrets TO service_role;

COMMIT;
