-- psql -v ON_ERROR_STOP=1 -f test/google.sql   (rolls back everything it does)
begin;
do $$
declare a text; b text; g1 uuid := gen_random_uuid(); g2 uuid := gen_random_uuid(); r jsonb; c text;
begin
  insert into auth.users(id) values (g1), (g2);
  assert not has_function_privilege('anon', 'public.google_login(text)', 'execute'), 'needs a JWT';
  assert public.google_login()->>'error' = 'google', 'no JWT';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', g1, 'app_metadata', '{"providers":["email"]}'::jsonb)::text, true);
  assert public.google_login()->>'error' = 'google' and public.google_signup('zz_g','G','x',1,1,'SYR')->>'error' = 'google', 'other providers refused';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', g1, 'app_metadata', '{"providers":["google"]}'::jsonb, 'user_metadata', '{"full_name":"Gee"}'::jsonb)::text, true);
  assert public.google_login() = '{"new":true,"name":"Gee"}';
  a := public.google_signup('zz_g','G','x',1,1,'SYR')->>'token'; assert a is not null;
  assert public.google_signup('zz_h','G','x',1,1,'SYR')->>'error' = 'google_taken';
  assert public.login_ways(a) = '{"admin":false,"pass":false,"google":true}';
  assert public.google_login()->>'token' is not null;
  assert public.login('zz_g','')->>'error' = 'bad_login' and public.login('zz_g',null)->>'error' = 'bad_login', 'no password way in';
  -- linking to a password account
  b := public.signup('zz_b','B','longpass1','y',2,2,'DEU')->>'token';
  assert public.google_login(b)->>'error' = 'google_taken', 'one Google, one account';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', g2, 'app_metadata', '{"providers":["google"]}'::jsonb)::text, true);
  assert public.google_signup('zz_b','G','x',1,1,'SYR')->>'error' = 'taken', 'handle stays with its owner';
  assert public.google_login(a)->>'error' = 'google_other';
  assert public.google_login(b) = '{"linked":true}'; assert public.google_login(b) = '{"linked":true}';
  assert public.login('zz_b','longpass1')->>'token' is not null and public.google_login()->>'token' is not null, 'both ways work';
  assert public.login_ways(b)->>'pass' = 'true';
  update app.users set banned = true where handle = 'zz_b'; assert public.google_login()->>'error' = 'banned'; update app.users set banned = false where handle = 'zz_b';
  -- deleting
  assert public.delete_me(b,'zz_b')->>'error' = 'bad_login', 'password accounts need the password';
  assert public.delete_me(a,'nope')->>'error' = 'bad_login' and public.delete_me(a,null)->>'error' = 'bad_login';
  c := app.new_code((select id from app.users where handle = 'zz_g'));
  a := public.reset_pass('zz_g',c,'newpass12')->>'token'; assert public.login_ways(a)->>'pass' = 'true', 'reset gives a password';
  assert public.delete_me(a,'zz_g')->>'error' = 'bad_login'; assert public.delete_me(a,'newpass12') = '{}';
  assert not exists (select 1 from auth.users where id = g1), 'Google record gone';
  raise notice 'google ok';
end $$;
rollback;
