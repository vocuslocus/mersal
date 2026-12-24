-- Mersal: slow mail. Every table lives in a schema the API does not expose;
-- clients reach it only through the security-definer functions below, so the
-- server alone decides when a letter has arrived and may be read.
create schema if not exists app;
revoke all on schema app from public;

create table app.users (
  id uuid primary key default gen_random_uuid(),
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  name text not null check (char_length(name) between 1 and 40),
  pass text not null,
  place text not null check (char_length(place) between 1 and 80),
  lat numeric(4,1) not null check (lat between -85 and 85),
  lon numeric(4,1) not null check (lon between -180 and 180),
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table app.sessions (
  token bytea primary key,
  user_id uuid not null references app.users on delete cascade,
  created_at timestamptz not null default now()
);
create index on app.sessions (user_id);
create table app.contacts (
  owner uuid not null references app.users on delete cascade,
  other uuid not null references app.users on delete cascade,
  blocked boolean not null default false,
  primary key (owner, other)
);
create index on app.contacts (other);
create table app.letters (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references app.users on delete cascade,
  recipient uuid not null references app.users on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  courier text not null check (courier in ('pigeon','bottle','ship','mail','camel','train','plane','custom')),
  title text not null check (char_length(title) between 1 and 40),
  speed numeric,
  from_place text not null,
  to_place text not null check (char_length(to_place) between 1 and 80),
  legs jsonb not null,
  hours double precision not null,
  fuzzy boolean not null,
  sent_at timestamptz not null default now(),
  arrives_at timestamptz not null,
  opened_at timestamptz,
  sender_hid boolean not null default false,
  recipient_hid boolean not null default false
);
create index on app.letters (sender, sent_at);
create index on app.letters (recipient, arrives_at);
alter table app.users enable row level security;
alter table app.sessions enable row level security;
alter table app.contacts enable row level security;
alter table app.letters enable row level security;

create function app.uid(p_token text) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid;
begin
  select user_id into u from app.sessions where token = extensions.digest(coalesce(p_token,''), 'sha256');
  if u is null then raise exception 'auth'; end if;
  return u;
end $$;

create function app.new_session(p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into app.sessions(token, user_id) values (extensions.digest(t, 'sha256'), p_user);
  return t;
end $$;

create function public.signup(p_handle text, p_name text, p_pass text, p_place text, p_lat float8, p_lon float8)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid; hd text := lower(trim(p_handle));
begin
  if hd is null or hd !~ '^[a-z0-9_]{3,20}$' then return '{"error":"bad_handle"}'; end if;
  if p_pass is null or char_length(p_pass) < 8 or octet_length(p_pass) > 72 then return '{"error":"bad_pass"}'; end if;
  insert into app.users(handle, name, pass, place, lat, lon)
  values (hd, trim(p_name), extensions.crypt(p_pass, extensions.gen_salt('bf', 10)), trim(p_place), p_lat, p_lon)
  on conflict (handle) do nothing returning id into u;
  if u is null then return '{"error":"taken"}'; end if;
  return jsonb_build_object('token', app.new_session(u));
end $$;

-- Returns errors instead of raising: raising would roll back the failure count.
create function public.login(p_handle text, p_pass text)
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
  update app.users set fails = 0, locked_until = null where id = r.id;
  return jsonb_build_object('token', app.new_session(r.id));
end $$;

create function public.logout(p_token text) returns void language sql security definer set search_path = '' as $$
  delete from app.sessions where token = extensions.digest(coalesce(p_token,''), 'sha256');
$$;

create function public.update_me(p_token text, p_name text, p_place text, p_lat float8, p_lon float8)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  update app.users set name = trim(p_name), place = trim(p_place), lat = p_lat, lon = p_lon where id = me;
end $$;

create function public.delete_me(p_token text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  delete from app.users where id = me and pass = extensions.crypt(coalesce(p_pass,''), pass);
  if not found then return '{"error":"bad_login"}'; end if;
  return '{}';
end $$;

create function public.add_contact(p_token text, p_handle text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); o uuid;
begin
  select id into o from app.users where handle = lower(trim(p_handle));
  if o is null then return '{"error":"no_user"}'; end if;
  if o = me then return '{"error":"self"}'; end if;
  insert into app.contacts(owner, other) values (me, o)
    on conflict (owner, other) do update set blocked = false;
  return jsonb_build_object('id', o);
end $$;

create function public.block_contact(p_token text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  insert into app.contacts(owner, other, blocked) select me, id, true from app.users where id = p_id and id <> me
    on conflict (owner, other) do update set blocked = true;
end $$;

create function public.send_letter(p_token text, p_to uuid, p_to_place text, p_body text, p_courier text,
  p_title text, p_speed float8, p_legs jsonb, p_hours float8)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); m app.users; o app.users; f boolean := p_courier = 'bottle'; k float8 := 1; i uuid;
begin
  select * into m from app.users where id = me for update;
  select * into o from app.users where id = coalesce(p_to, me);
  if o.id is null then return '{"error":"no_user"}'; end if;
  if exists (select 1 from app.contacts where owner = o.id and other = me and blocked) then return '{"error":"blocked"}'; end if;
  if (select count(*) from app.letters where sender = me and sent_at > now() - interval '1 day') >= 100 then return '{"error":"limit"}'; end if;
  if p_hours is null or not (p_hours >= 0.016 and p_hours <= 90000) then return '{"error":"hours"}'; end if;
  if p_legs is null or jsonb_typeof(p_legs) <> 'array' or pg_column_size(p_legs) > 60000 then return '{"error":"legs"}'; end if;
  if p_body is null or trim(p_body) = '' then return '{"error":"empty"}'; end if;
  -- The sea keeps its own time: a bottle takes 0.8 to 1.6 times the estimate.
  if f then k := 0.8 + random() * 0.8; end if;
  insert into app.letters(sender, recipient, body, courier, title, speed, from_place, to_place, legs, hours, fuzzy, arrives_at)
  values (me, o.id, p_body, p_courier, trim(p_title), p_speed, m.place,
    case when o.id = me then trim(p_to_place) else o.place end, p_legs, p_hours, f, now() + p_hours * k * interval '1 hour')
  returning id into i;
  if o.id <> me then
    insert into app.contacts(owner, other) values (me, o.id), (o.id, me) on conflict do nothing;
  end if;
  return jsonb_build_object('id', i);
end $$;

create function public.open_letter(p_token text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); b text;
begin
  update app.letters set opened_at = coalesce(opened_at, now())
    where id = p_id and recipient = me and arrives_at <= now() returning body into b;
  if b is null then return '{"error":"not_yet"}'; end if;
  return jsonb_build_object('body', b);
end $$;

-- On the way: only the sender may call a letter back. After arrival: hide it from your own list.
create function public.remove_letter(p_token text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  delete from app.letters where id = p_id and sender = me and arrives_at > now();
  update app.letters set sender_hid = sender_hid or sender = me, recipient_hid = recipient_hid or recipient = me
    where id = p_id and arrives_at <= now() and me in (sender, recipient);
  delete from app.letters where id = p_id and sender_hid and recipient_hid;
end $$;

-- Polled often. When nothing changed since p_sig, only {now, same} goes over the wire.
create function public.my_state(p_token text, p_sig text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); sig text;
begin
  select md5(concat(
    (select string_agg(concat_ws('|', l.id, l.arrives_at <= now(), l.opened_at, l.sender_hid, l.recipient_hid), ',' order by l.id)
      from app.letters l where me in (l.sender, l.recipient)), '#',
    (select string_agg(concat_ws('|', u.id, u.name, u.place, u.lat, u.lon, c.blocked), ',' order by u.id)
      from app.contacts c join app.users u on u.id = c.other where c.owner = me), '#',
    (select concat_ws('|', name, place, lat, lon) from app.users where id = me))) into sig;
  if sig = p_sig then return jsonb_build_object('now', now(), 'same', true); end if;
  return jsonb_build_object(
    'now', now(), 'sig', sig,
    'me', (select jsonb_build_object('id',id,'handle',handle,'name',name,'place',place,'lat',lat,'lon',lon) from app.users where id = me),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'handle',u.handle,'name',u.name,'place',u.place,'lat',u.lat,'lon',u.lon) order by u.name)
      from app.contacts c join app.users u on u.id = c.other where c.owner = me and not c.blocked), '[]'),
    'letters', coalesce((select jsonb_agg(x order by x->>'sent_at' desc) from (
      select jsonb_build_object('id',l.id,'mine',l.sender = me,'to_me',l.recipient = me,
        'other', case when l.sender = me then r.name else s.name end,
        'other_id', case when l.sender = me then r.id else s.id end,
        'courier',l.courier,'title',l.title,'speed',l.speed,'from_place',l.from_place,'to_place',l.to_place,
        'legs',l.legs,'hours',l.hours,'fuzzy',l.fuzzy,'sent_at',l.sent_at,'arrived',l.arrives_at <= now(),
        -- the exact arrival of a bottle stays unknown until it lands
        'arrives_at', case when not l.fuzzy or l.arrives_at <= now() then l.arrives_at end,
        'opened_at',l.opened_at,
        'body', case when (l.sender = me and l.recipient <> me) or (l.recipient = me and l.opened_at is not null) then l.body end) x
      from app.letters l join app.users s on s.id = l.sender join app.users r on r.id = l.recipient
      where (l.sender = me and not l.sender_hid) or (l.recipient = me and not l.recipient_hid
        and not exists (select 1 from app.contacts c where c.owner = me and c.other = l.sender and c.blocked))
      order by l.sent_at desc limit 300) q), '[]'));
end $$;

-- Small poll for the Android background check.
create function public.arrived(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'from',s.name,'title',l.title,'place',l.from_place))
    from app.letters l join app.users s on s.id = l.sender
    where l.recipient = me and l.arrives_at <= now() and l.opened_at is null and not l.recipient_hid
      and not exists (select 1 from app.contacts c where c.owner = me and c.other = l.sender and c.blocked)), '[]');
end $$;

revoke all on all functions in schema app from public;
revoke all on function public.signup(text,text,text,text,float8,float8), public.login(text,text), public.logout(text),
  public.update_me(text,text,text,float8,float8), public.delete_me(text,text), public.add_contact(text,text),
  public.block_contact(text,uuid), public.send_letter(text,uuid,text,text,text,text,float8,jsonb,float8),
  public.open_letter(text,uuid), public.remove_letter(text,uuid), public.my_state(text,text), public.arrived(text) from public, authenticated;
grant execute on function public.signup(text,text,text,text,float8,float8), public.login(text,text), public.logout(text),
  public.update_me(text,text,text,float8,float8), public.delete_me(text,text), public.add_contact(text,text),
  public.block_contact(text,uuid), public.send_letter(text,uuid,text,text,text,text,float8,jsonb,float8),
  public.open_letter(text,uuid), public.remove_letter(text,uuid), public.my_state(text,text), public.arrived(text) to anon;
