-- What Supabase provides and a plain Postgres lacks. Load before db/*.sql, for tests only.
do $$ begin create role anon; exception when others then null; end $$;
do $$ begin create role authenticated; exception when others then null; end $$;
create schema extensions; create extension pgcrypto schema extensions; grant usage on schema extensions to anon, authenticated;
create schema auth; create table auth.users (id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
