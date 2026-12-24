-- psql -v ON_ERROR_STOP=1 -f test/admin.sql   (rolls back everything it does)
begin;
do $$
declare a text; b text; c text; bid uuid; aid uuid; r jsonb;
begin
  a := public.signup('zz_a','A','longpass1','x',33.5,36.3,'SYR')->>'token'; b := public.signup('zz_b','B','longpass1','y',52.5,13.4,'DEU')->>'token';
  select id into aid from app.users where handle = 'zz_a'; select id into bid from app.users where handle = 'zz_b';
  assert public.admin_state(a)->>'error' = 'forbidden' and public.admin_ban(a,bid,true)->>'error' = 'forbidden' and public.admin_code(a,bid)->>'error' = 'forbidden';
  update app.users set admin = true where id = aid;
  perform public.send_letter(b,aid,null,'SECRETBODY','pigeon','p',null,'[]',96);
  r := public.admin_state(a,'ZZ_B'); assert jsonb_array_length(r->'list') = 1 and (r->'list'->0->>'sent')::int = 1, r::text;
  assert public.admin_state(a)::text !~ 'SECRETBODY|pass|recovery|"lat"', 'no private fields';
  c := public.admin_code(a,bid)->>'code';
  assert public.admin_ban(a,aid,true)->>'error' = 'is_admin' and public.admin_code(a,aid)->>'error' = 'is_admin';
  assert public.admin_ban(a,bid,true) = '{}';
  begin perform public.my_state(b); assert false, 'suspended session must die'; exception when raise_exception then null; end;
  assert public.login('zz_b','longpass1')->>'error' = 'banned' and public.login('zz_b','wrong')->>'error' = 'bad_login';
  assert public.reset_pass('zz_b',c,'newpass12')->>'error' = 'banned';
  perform public.admin_ban(a,bid,false); assert public.reset_pass('zz_b',c,'newpass12')->>'token' is not null;
  raise notice 'admin ok';
end $$;
rollback;
