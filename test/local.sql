-- What Supabase provides and a plain Postgres lacks. Load before db/*.sql, for tests only.
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
create schema extensions; create extension pgcrypto schema extensions; grant usage on schema extensions to anon, authenticated;
