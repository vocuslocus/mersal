-- Password recovery, letters that cannot be recalled,
-- stamps, ranks, weekly missions, bridges between friends, and GPS-based places.
alter table app.users add column country text check (country ~ '^[A-Z0-9]{3}$'), add column km float8 not null default 0,
  add column loc_at timestamptz, add column recovery bytea;
alter table app.contacts add column n int not null default 0, add column km float8 not null default 0;
alter table app.letters add column from_country text, add column to_country text, add column km float8 not null default 0,
  add column paper smallint not null default 0, add column road jsonb;
create table app.stamps (
  user_id uuid not null references app.users on delete cascade,
  key text not null,
  n int not null default 1,
  rarity smallint not null default 0,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table app.stamps enable row level security;

create function app.dist(a_lat numeric, a_lon numeric, b_lat numeric, b_lon numeric) returns float8 language sql immutable set search_path = '' as $$
  select 12742 * asin(least(1, sqrt(power(sind((b_lat - a_lat)::float8 / 2), 2)
    + cosd(a_lat::float8) * cosd(b_lat::float8) * power(sind((b_lon - a_lon)::float8 / 2), 2))));
$$;
create function app.rank(p_km float8) returns int language sql immutable set search_path = '' as $$
  select case when p_km >= 384400 then 6 when p_km >= 100000 then 5 when p_km >= 40075 then 4 when p_km >= 15000 then 3
    when p_km >= 5000 then 2 when p_km >= 1000 then 1 else 0 end;
$$;
create function app.week() returns text language sql stable set search_path = '' as $$ select to_char(now() at time zone 'utc', 'IYYY-IW'); $$;
create function app.mission() returns int language sql stable set search_path = '' as $$ select to_char(now() at time zone 'utc', 'IW')::int % 8; $$;

-- Adds one stamp, keeping the best rarity seen. 'new' tells the page to celebrate.
create function app.give(p_user uuid, p_key text, p_rarity int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s app.stamps;
begin
  insert into app.stamps(user_id, key, rarity) values (p_user, p_key, p_rarity)
    on conflict (user_id, key) do update set n = app.stamps.n + 1, last_at = now(), rarity = greatest(app.stamps.rarity, excluded.rarity)
    returning * into s;
  return jsonb_build_object('key', s.key, 'n', s.n, 'rarity', p_rarity, 'new', s.n = 1);
end $$;
create function app.once(p_user uuid, p_key text, p_when boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(p_when, false) or exists (select 1 from app.stamps where user_id = p_user and key = p_key) then return '[]'; end if;
  return jsonb_build_array(app.give(p_user, p_key));
end $$;

-- Everything one side earns when a letter is opened.
create function app.reward(l app.letters, p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare mate uuid := case when l.sender = p_user then l.recipient else l.sender end;
  land text := case when l.sender = p_user then l.to_country else l.from_country end; g jsonb := '[]'; total float8;
begin
  update app.contacts set n = n + 1, km = km + l.km where owner = p_user and contacts.other = mate;
  update app.users set km = users.km + l.km where id = p_user returning users.km into total;
  g := g || app.give(p_user, 'c:' || l.courier);
  if land is not null then g := g || app.give(p_user, 'k:' || land); end if;
  if l.road is not null then g := g || app.give(p_user, 'r:' || (l.road->>'c') || ':' || (l.road->>'n'), (l.road->>'r')::int); end if;
  g := g || app.once(p_user, 's:sent', l.sender = p_user) || app.once(p_user, 's:got', l.recipient = p_user)
    || app.once(p_user, 's:far', l.km >= 5000) || app.once(p_user, 's:patient', l.opened_at - l.sent_at >= interval '30 days')
    || app.once(p_user, 's:reply', exists (select 1 from app.letters x where x.sender = l.recipient and x.recipient = l.sender and x.opened_at is not null))
    || app.once(p_user, 's:friends', (select count(*) from app.contacts where owner = p_user and n > 0) >= 5)
    || app.once(p_user, 's:fleet', (select count(*) from app.stamps where user_id = p_user and key like 'c:%') >= 8)
    || app.once(p_user, 's:earth', total >= 40075) || app.once(p_user, 's:moon', total >= 384400);
  return g;
end $$;

-- There is no email, so a 60-bit code shown once is the way back in. Only its hash is kept.
create function app.new_code(p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare b bytea := extensions.gen_random_bytes(12); c text := '';
begin
  for i in 0..11 loop c := c || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b, i) % 32 + 1, 1); end loop;
  update app.users set recovery = extensions.digest(c, 'sha256') where id = p_user;
  return substr(c, 1, 4) || '-' || substr(c, 5, 4) || '-' || substr(c, 9, 4);
end $$;
create function public.new_code(p_token text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  if not exists (select 1 from app.users where id = me and pass = extensions.crypt(coalesce(p_pass, ''), pass)) then return '{"error":"bad_pass_now"}'; end if;
  return jsonb_build_object('code', app.new_code(me));
end $$;
-- A code works once: it sets the password, signs every device out and hands back a fresh code.
create function public.reset_pass(p_handle text, p_code text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  if p_pass is null or char_length(p_pass) < 8 or octet_length(p_pass) > 72 then return '{"error":"bad_pass"}'; end if;
  select id into u from app.users where handle = lower(trim(p_handle))
    and recovery = extensions.digest(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'sha256') for update;
  if u is null then return '{"error":"bad_code"}'; end if;
  update app.users set pass = extensions.crypt(p_pass, extensions.gen_salt('bf', 10)), fails = 0, locked_until = null where id = u;
  delete from app.sessions where user_id = u;
  return jsonb_build_object('token', app.new_session(u), 'code', app.new_code(u));
end $$;

-- A letter that has left cannot be called back; one that has arrived can be cleared from your own list.
create or replace function public.remove_letter(p_token text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin
  update app.letters set sender_hid = sender_hid or sender = me, recipient_hid = recipient_hid or recipient = me
    where id = p_id and arrives_at <= now() and me in (sender, recipient);
  delete from app.letters where id = p_id and sender_hid and recipient_hid;
end $$;

drop function public.signup(text,text,text,text,float8,float8);
create function public.signup(p_handle text, p_name text, p_pass text, p_place text, p_lat float8, p_lon float8, p_country text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid; hd text := lower(trim(p_handle));
begin
  if hd is null or hd !~ '^[a-z0-9_]{3,20}$' then return '{"error":"bad_handle"}'; end if;
  if p_pass is null or char_length(p_pass) < 8 or octet_length(p_pass) > 72 then return '{"error":"bad_pass"}'; end if;
  insert into app.users(handle, name, pass, place, lat, lon, country, loc_at)
  values (hd, trim(p_name), extensions.crypt(p_pass, extensions.gen_salt('bf', 10)), trim(p_place), p_lat, p_lon, p_country, now())
  on conflict (handle) do nothing returning id into u;
  if u is null then return '{"error":"taken"}'; end if;
  return jsonb_build_object('token', app.new_session(u), 'code', app.new_code(u));
end $$;

-- Your place now comes from the device only.
drop function public.update_me(text,text,text,float8,float8);
create function public.set_name(p_token text, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin update app.users set name = trim(p_name) where id = me; end $$;
create function public.set_place(p_token text, p_place text, p_lat float8, p_lon float8, p_country text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token);
begin update app.users set place = trim(p_place), lat = p_lat, lon = p_lon, country = p_country, loc_at = now() where id = me; end $$;

drop function public.send_letter(text,uuid,text,text,text,text,float8,jsonb,float8);
create function public.send_letter(p_token text, p_to uuid, p_to_place text, p_body text, p_courier text,
  p_title text, p_speed float8, p_legs jsonb, p_hours float8, p_paper int default 0, p_via jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); m app.users; o app.users; f boolean := p_courier = 'bottle'; k float8 := 1; i uuid;
  d float8; dice float8 := random(); rd jsonb; w jsonb := '[]'; hit boolean;
begin
  select * into m from app.users where id = me for update;
  select * into o from app.users where id = coalesce(p_to, me);
  if o.id is null then return '{"error":"no_user"}'; end if;
  if exists (select 1 from app.contacts where owner = o.id and other = me and blocked) then return '{"error":"blocked"}'; end if;
  if (select count(*) from app.letters where sender = me and sent_at > now() - interval '1 day') >= 100 then return '{"error":"limit"}'; end if;
  if p_hours is null or not (p_hours >= 0.016 and p_hours <= 90000) then return '{"error":"hours"}'; end if;
  if p_legs is null or jsonb_typeof(p_legs) <> 'array' or pg_column_size(p_legs) > 60000 then return '{"error":"legs"}'; end if;
  if p_body is null or trim(p_body) = '' then return '{"error":"empty"}'; end if;
  if coalesce(p_paper, 0) not between 0 and app.rank(m.km) then return '{"error":"paper"}'; end if;
  d := app.dist(m.lat, m.lon, o.lat, o.lon);
  -- Built-in couriers earn distance, so they cannot beat the plane.
  if o.id <> me and p_courier <> 'custom' and p_hours < d / 900 then return '{"error":"legs"}'; end if;
  -- One city on the way slips a stamp into the envelope; which one stays secret until it is opened.
  if o.id <> me and p_courier <> 'custom' and jsonb_typeof(p_via) = 'array' and jsonb_array_length(p_via) between 1 and 40 then
    rd := p_via -> floor(random() * jsonb_array_length(p_via))::int;
    if coalesce(rd->>1, '') ~ '^[A-Z0-9]{3}$' and char_length(rd->>0) between 1 and 60 then
      rd := jsonb_build_object('n', rd->>0, 'c', rd->>1, 'r', case when dice < 0.05 then 2 when dice < 0.3 then 1 else 0 end);
    else rd := null; end if;
  end if;
  if o.id <> me then
    hit := case app.mission() when 0 then p_courier = 'pigeon' when 1 then char_length(p_body) >= 300 when 2 then f
      when 3 then p_courier = 'mail' when 4 then p_courier = 'camel' when 6 then p_courier = 'ship' when 7 then p_courier = 'train'
      else not exists (select 1 from app.letters where sender = me and recipient = o.id and sent_at > now() - interval '14 days') end;
    w := app.once(me, 'w:' || app.week() || ':' || app.mission(), hit);
  end if;
  -- The sea keeps its own time: a bottle takes 0.8 to 1.6 times the estimate.
  if f then k := 0.8 + random() * 0.8; end if;
  insert into app.letters(sender, recipient, body, courier, title, speed, from_place, to_place, legs, hours, fuzzy, arrives_at,
    from_country, to_country, km, paper, road)
  values (me, o.id, p_body, p_courier, trim(p_title), p_speed, m.place,
    case when o.id = me then trim(p_to_place) else o.place end, p_legs, p_hours, f, now() + p_hours * k * interval '1 hour',
    m.country, o.country, case when o.id = me or p_courier = 'custom' then 0 else d end, coalesce(p_paper, 0), rd)
  returning id into i;
  if o.id <> me then
    insert into app.contacts(owner, other) values (me, o.id), (o.id, me) on conflict do nothing;
  end if;
  return jsonb_build_object('id', i, 'gifts', w);
end $$;

create or replace function public.open_letter(p_token text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); l app.letters; g jsonb := '[]';
begin
  select * into l from app.letters where id = p_id and recipient = me and arrives_at <= now() for update;
  if l.id is null then return '{"error":"not_yet"}'; end if;
  if l.opened_at is null then
    update app.letters set opened_at = now() where id = p_id returning * into l;
    if l.sender <> me then g := app.reward(l, me); perform app.reward(l, l.sender); end if;
  end if;
  return jsonb_build_object('body', l.body, 'gifts', g, 'road', l.road);
end $$;

create or replace function public.my_state(p_token text, p_sig text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := app.uid(p_token); sig text;
begin
  select md5(concat(app.week(), '#',
    (select string_agg(concat_ws('|', l.id, l.arrives_at <= now(), l.opened_at, l.sender_hid, l.recipient_hid), ',' order by l.id)
      from app.letters l where me in (l.sender, l.recipient)), '#',
    (select string_agg(concat_ws('|', u.id, u.name, u.place, u.lat, u.lon, c.blocked, c.n), ',' order by u.id)
      from app.contacts c join app.users u on u.id = c.other where c.owner = me), '#',
    (select concat_ws('|', sum(n), count(*)) from app.stamps where user_id = me), '#',
    (select concat_ws('|', name, place, lat, lon, km, loc_at, recovery is not null) from app.users where id = me))) into sig;
  if sig = p_sig then return jsonb_build_object('now', now(), 'same', true); end if;
  return jsonb_build_object(
    'now', now(), 'sig', sig, 'week', app.week(), 'mission', app.mission(),
    'me', (select jsonb_build_object('id',id,'handle',handle,'name',name,'place',place,'lat',lat,'lon',lon,'country',country,'km',km,'rank',app.rank(km),'loc_at',loc_at,'code',recovery is not null) from app.users where id = me),
    'stamps', coalesce((select jsonb_agg(jsonb_build_object('key',key,'n',n,'rarity',rarity,'at',first_at) order by last_at desc) from app.stamps where user_id = me), '[]'),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'handle',u.handle,'name',u.name,'place',u.place,'lat',u.lat,'lon',u.lon,'n',c.n,'km',c.km) order by u.name)
      from app.contacts c join app.users u on u.id = c.other where c.owner = me and not c.blocked), '[]'),
    'letters', coalesce((select jsonb_agg(x order by x->>'sent_at' desc) from (
      select jsonb_build_object('id',l.id,'mine',l.sender = me,'to_me',l.recipient = me,
        'other', case when l.sender = me then r.name else s.name end,
        'other_id', case when l.sender = me then r.id else s.id end,
        'courier',l.courier,'title',l.title,'speed',l.speed,'from_place',l.from_place,'to_place',l.to_place,
        'legs',l.legs,'hours',l.hours,'fuzzy',l.fuzzy,'paper',l.paper,'sent_at',l.sent_at,'arrived',l.arrives_at <= now(),
        -- the exact arrival of a bottle stays unknown until it lands
        'arrives_at', case when not l.fuzzy or l.arrives_at <= now() then l.arrives_at end,
        'opened_at',l.opened_at, 'road', case when l.opened_at is not null then l.road end,
        'body', case when (l.sender = me and l.recipient <> me) or (l.recipient = me and l.opened_at is not null) then l.body end) x
      from app.letters l join app.users s on s.id = l.sender join app.users r on r.id = l.recipient
      where (l.sender = me and not l.sender_hid) or (l.recipient = me and not l.recipient_hid
        and not exists (select 1 from app.contacts c where c.owner = me and c.other = l.sender and c.blocked))
      order by l.sent_at desc limit 300) q), '[]'));
end $$;

revoke all on all functions in schema app from public;
revoke all on function public.signup(text,text,text,text,float8,float8,text), public.new_code(text,text), public.reset_pass(text,text,text), public.set_name(text,text), public.set_place(text,text,float8,float8,text),
  public.send_letter(text,uuid,text,text,text,text,float8,jsonb,float8,int,jsonb) from public, authenticated;
grant execute on function public.signup(text,text,text,text,float8,float8,text), public.new_code(text,text), public.reset_pass(text,text,text), public.set_name(text,text), public.set_place(text,text,float8,float8,text),
  public.send_letter(text,uuid,text,text,text,text,float8,jsonb,float8,int,jsonb) to anon;
