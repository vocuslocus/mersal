-- Google sign-in. Supabase Auth checks Google's answer and issues a JWT; these functions trade it for a Mersal session.
alter table app.users add column auth_id uuid unique, add column has_pass boolean not null default true;

-- Setting a password through a recovery code turns a Google-only account into one with a password.
create function app.pass_set() returns trigger language plpgsql set search_path = '' as $$ begin new.has_pass := true; return new; end $$;
create trigger pass_set before update of pass on app.users for each row execute function app.pass_set();

create function app.google() returns uuid language sql stable security definer set search_path = '' as $$
  select auth.uid() where auth.jwt()->'app_metadata'->'providers' ? 'google';
$$;
-- With p_token it links Google to that account; without, it signs in, or says the person is new.
create function public.google_login(p_token text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g uuid := app.google(); u app.users; me uuid;
begin
  if g is null then return '{"error":"google"}'; end if;
  select * into u from app.users where auth_id = g for update;
  if p_token is not null then
    me := app.uid(p_token);
    if u.id <> me then return '{"error":"google_taken"}'; end if;
    update app.users set auth_id = g where id = me and (auth_id is null or auth_id = g);
    if not found then return '{"error":"google_other"}'; end if;
    return '{"linked":true}';
  end if;
  if u.id is null then return jsonb_build_object('new', true, 'name', left(auth.jwt()->'user_metadata'->>'full_name', 40)); end if;
  if u.banned then return '{"error":"banned"}'; end if;
  return jsonb_build_object('token', app.new_session(u.id));
end $$;
create function public.google_signup(p_handle text, p_name text, p_place text, p_lat float8, p_lon float8, p_country text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g uuid := app.google(); u uuid; hd text := lower(trim(p_handle));
begin
  if g is null then return '{"error":"google"}'; end if;
  if hd is null or hd !~ '^[a-z0-9_]{3,20}$' then return '{"error":"bad_handle"}'; end if;
  if exists (select 1 from app.users where auth_id = g) then return '{"error":"google_taken"}'; end if;
  -- The password is random and never shown, so the password form cannot open this account.
  insert into app.users(handle, name, pass, place, lat, lon, country, loc_at, auth_id, has_pass)
  values (hd, trim(p_name), extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf', 10)), trim(p_place), p_lat, p_lon, p_country, now(), g, false)
  on conflict do nothing returning id into u;
  if u is null then return '{"error":"taken"}'; end if;
  return jsonb_build_object('token', app.new_session(u));
end $$;
create function public.login_ways(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('admin', admin, 'pass', has_pass, 'google', auth_id is not null) from app.users where id = app.uid(p_token);
$$;

-- An account without a password confirms with its username. The Google record at Supabase goes too.
create or replace function public.delete_me(p_token text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); g uuid;
begin
  delete from app.users where id = me and case when has_pass then pass = extensions.crypt(coalesce(p_pass,''), pass)
    else lower(trim(p_pass)) = handle end returning auth_id into g;
  if not found then return '{"error":"bad_login"}'; end if;
  delete from auth.users where id = g;
  return '{}';
end $$;

revoke all on function app.google(), app.pass_set() from public;
revoke all on function public.google_login(text), public.google_signup(text,text,text,float8,float8,text), public.login_ways(text) from public, anon, authenticated;
grant execute on function public.google_login(text), public.google_signup(text,text,text,float8,float8,text) to authenticated;
grant execute on function public.login_ways(text) to anon;
