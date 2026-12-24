-- psql -v ON_ERROR_STOP=1 -f test/rewards.sql   (rolls back everything it does)
begin;
do $$
declare a text; b text; bid uuid; i uuid; r jsonb; s jsonb; legs jsonb := '[{"k":"air","p":[[36.3,33.5],[13.4,52.5]],"km":2792,"h":40}]';
begin
  a := public.signup('zz_a','A','longpass1','دمشق',33.5,36.3,'SYR')->>'token'; b := public.signup('zz_b','B','longpass1','برلين',52.5,13.4,'DEU')->>'token';
  bid := (public.add_contact(a,'zz_b')->>'id')::uuid;
  assert public.send_letter(a,bid,null,'x','plane','p',null,legs,0.5)->>'error' = 'legs', 'too fast for a built-in courier';
  assert public.send_letter(a,bid,null,'x','plane','p',null,legs,5,3)->>'error' = 'paper', 'locked paper';
  r := public.send_letter(a,bid,null,repeat('x',300),'pigeon','p',null,legs,96,0,'[["وارسو","POL"]]'); i := (r->>'id')::uuid;
  assert (public.my_state(b)->'letters'->0->'road') = 'null'::jsonb, 'road stamp stays secret';
  assert jsonb_array_length(public.my_state(b)->'stamps') = 0;
  update app.letters set arrives_at = now() where id = i;
  r := public.open_letter(b,i); assert r->'gifts' @> '[{"key":"k:SYR","new":true},{"key":"r:POL:وارسو"},{"key":"c:pigeon"},{"key":"s:got"}]', r::text;
  assert public.open_letter(b,i)->'gifts' = '[]', 'no double reward';
  s := public.my_state(a); assert s->'stamps' @> '[{"key":"k:DEU"},{"key":"s:sent"}]', 'sender earns too';
  assert (s->'me'->>'km')::float between 2700 and 2900 and (s->'me'->>'rank')::int = 1; assert (s->'people'->0->>'n')::int = 1;
  assert public.send_letter(a,bid,null,'x','custom','p',9e5,legs,0.02)->>'id' is not null;
  -- custom couriers and letters to yourself earn no distance
  update app.letters set arrives_at = now(); perform public.open_letter(b,(select id from app.letters where courier='custom'));
  assert (public.my_state(a)->'me'->>'km')::float < 2900;
  assert (public.my_state(b, public.my_state(b)->>'sig')->>'same')::bool;
  raise notice 'rewards ok';
end $$;
rollback;
