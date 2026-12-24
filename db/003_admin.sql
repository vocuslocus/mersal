-- Admin page: counts, suspending accounts, issuing recovery codes. Nothing here returns letter contents.
-- The first admin is named by hand:  update app.users set admin = true where handle = '…';
alter table app.users add column admin boolean not null default false, add column banned boolean not null default false;

create function app.is_admin(p_token text) returns boolean language sql stable security definer set search_path = '' as $$
  select admin from app.users where id = app.uid(p_token);
$$;
create function public.admin_state(p_token text, p_q text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_q, '')));
begin
  if not app.is_admin(p_token) then return '{"error":"forbidden"}'; end if;
  return jsonb_build_object(
    'users', (select count(*) from app.users), 'fresh', (select count(*) from app.users where created_at > now() - interval '7 days'),
    'active', (select count(distinct sender) from app.letters where sent_at > now() - interval '7 days'),
    'banned', (select count(*) from app.users where banned),
    'letters', (select count(*) from app.letters), 'moving', (select count(*) from app.letters where arrives_at > now()),
    'today', (select count(*) from app.letters where sent_at > now() - interval '1 day'),
    'list', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id, handle, name, country, created_at, banned, admin, (select count(*) from app.letters l where l.sender = u.id) as sent
      from app.users u where q = '' or strpos(handle, q) > 0 or strpos(lower(name), q) > 0 order by created_at desc limit 50) x), '[]'));
end $$;
create function public.admin_ban(p_token text, p_id uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin(p_token) then return '{"error":"forbidden"}'; end if;
  update app.users set banned = p_on where id = p_id and not admin;
  if not found then return '{"error":"is_admin"}'; end if;
  if p_on then delete from app.sessions where user_id = p_id; end if;
  return '{}';
end $$;
create function public.admin_code(p_token text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin(p_token) then return '{"error":"forbidden"}'; end if;
  perform 1 from app.users where id = p_id and not admin for update;
  if not found then return '{"error":"is_admin"}'; end if;
  return jsonb_build_object('code', app.new_code(p_id));
end $$;

-- Same as before, plus the suspended check once the password or code has proved right.
create or replace function public.login(p_handle text, p_pass text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r app.users;
begin
  select * into r from app.users where handle = lower(trim(p_handle)) for update;
  if r.id is null then return '{"error":"bad_login"}'; end if;
  if r.locked_until > now() then return '{"error":"locked"}'; end if;
  if r.pass <> extensions.crypt(coalesce(p_pass,''), r.pass) then
    update app.users set fails = case when r.fails >= 7 then 0 else r.fails + 1 end,
      locked_until = case when r.fails >= 7 then now() + interval '10 minutes' end where id = r.id;
    return '{"error":"bad_login"}';
  end if;
  if r.banned then return '{"error":"banned"}'; end if;
  update app.users set fails = 0, locked_until = null where id = r.id;
  return jsonb_build_object('token', app.new_session(r.id));
end $$;
create or replace function public.reset_pass(p_handle text, p_code text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users;
begin
  if p_pass is null or char_length(p_pass) < 8 or octet_length(p_pass) > 72 then return '{"error":"bad_pass"}'; end if;
  select * into u from app.users where handle = lower(trim(p_handle))
    and recovery = extensions.digest(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'sha256') for update;
  if u.id is null then return '{"error":"bad_code"}'; end if;
  if u.banned then return '{"error":"banned"}'; end if;
  update app.users set pass = extensions.crypt(p_pass, extensions.gen_salt('bf', 10)), fails = 0, locked_until = null where id = u.id;
  delete from app.sessions where user_id = u.id;
  return jsonb_build_object('token', app.new_session(u.id), 'code', app.new_code(u.id));
end $$;

revoke all on function app.is_admin(text) from public;
revoke all on function public.admin_state(text,text), public.admin_ban(text,uuid,boolean), public.admin_code(text,uuid) from public, authenticated;
grant execute on function public.admin_state(text,text), public.admin_ban(text,uuid,boolean), public.admin_code(text,uuid) to anon;
