(async () => {
  const $ = id => document.getElementById(id), { COURIERS, Router, locate } = Route;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const native = window.MersalAndroid; // bridge from the Android shell, if any
  if (native) document.documentElement.classList.add('app');
  const mem = { get(k) { try { return JSON.parse(localStorage.getItem('mersal.' + k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('mersal.' + k) : localStorage.setItem('mersal.' + k, JSON.stringify(v)); } catch {} } };

  // ---------- words ----------
  const count = (n, [one, two, few, many]) => n === 1 ? one : n === 2 ? two : `${n.toLocaleString('en')} ${n % 100 >= 3 && n % 100 <= 10 ? few : many}`;
  const U = [[8760, ['سنة', 'سنتين', 'سنين', 'سنة']], [720, ['شهر', 'شهرين', 'أشهر', 'شهر']], [24, ['يوم', 'يومين', 'أيام', 'يوم']], [1, ['ساعة', 'ساعتين', 'ساعات', 'ساعة']], [1 / 60, ['دقيقة', 'دقيقتين', 'دقايق', 'دقيقة']]];
  const span = (h, parts = 2) => {
    if (h < 1 / 60) return 'أقل من دقيقة';
    let i = U.findIndex(u => h >= u[0] * .9999), out = [];
    for (; i < U.length && parts; i++, parts--) {
      const last = parts === 1 || i === U.length - 1, n = last ? Math.round(h / U[i][0]) : Math.floor(h / U[i][0] + 1e-9);
      if (n) out.push(count(n, U[i][1])); h -= n * U[i][0]; if (h <= 0) break;
    }
    return out.join(' و');
  };
  const km = n => `${Math.round(n).toLocaleString('en')} كم`;
  const day = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const dayY = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
  const when = t => Math.abs(t - now()) > 200 * 864e5 ? dayY.format(t) : day.format(t);
  const ERR = {
    bad_handle: 'اسم المستخدم لازم يكون 3 إلى 20 حرف إنكليزي صغير أو رقم أو _', bad_pass: 'كلمة السر لازم تكون 8 أحرف على الأقل', taken: 'اسم المستخدم مأخوذ، جرّب غيرو',
    bad_login: 'اسم المستخدم أو كلمة السر غلط', bad_code: 'اسم المستخدم أو رمز الاسترجاع غلط', google: 'ما كمل الدخول بـ Google. جرّب مرة تانية', google_taken: 'حساب Google هاد مربوط بحساب مرسال تاني', google_other: 'حسابك مربوط بحساب Google تاني', banned: 'هالحساب موقوف', forbidden: 'هالصفحة للأدمن بس', is_admin: 'ما فيك تعمل هالشي لحساب أدمن', bad_pass_now: 'كلمة السر غلط', locked: 'محاولات كتير. جرّب بعد 10 دقايق', no_user: 'ما في حدا بهالاسم. تأكد من التهجئة', self: 'هاد إنت! اختار «لنفسي» لتبعت لحالك',
    blocked: 'ما فيك تبعت لهالشخص', limit: 'وصلت لحد 100 رسالة باليوم. جرّب بكرا', hours: 'السرعة هيك بتخلي الرحلة أطول من 10 سنين. زيد السرعة', legs: 'ما قدرنا نحسب الطريق. جرّب وسيلة تانية', empty: 'الرسالة فاضية', not_yet: 'الرسالة لسا ما وصلت', paper: 'هالورق لسا مقفول', gps: 'ما قدرنا نحدد مكانك. شغّل خدمة الموقع (GPS) وجرّب مرة تانية', gps_denied: 'مرسال بيشتغل بمكانك الحقيقي بس. اسمح بالموقع من إعدادات المتصفح أو التطبيق، وجرّب مرة تانية', net: 'ما في اتصال. تأكد من الإنترنت وجرّب مرة تانية'
  };
  const PATHS = { mix: 'مختلط', land: 'بر', sea: 'بحر', air: 'جو' }, KIND = { land: 'بر', sea: 'بحر', air: 'جو', wait: 'فرز' };

  // ---------- server ----------
  let token = mem.get('token'), S = null, skew = 0, view = '', current = null;
  const now = () => Date.now() + skew;
  async function rpc(name, args = {}, jwt) {
    let r, j;
    try {
      r = await fetch(`${MERSAL.url}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: MERSAL.key, 'Content-Type': 'application/json', ...(jwt && { Authorization: 'Bearer ' + jwt }) }, body: JSON.stringify(args), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
      const t = await r.text(); j = t ? JSON.parse(t) : null;
    } catch { throw new Error('net'); }
    if (!r.ok) { if (j?.message === 'auth') { drop(); throw new Error('auth'); } throw new Error(jwt && r.status === 401 ? 'google' : 'net'); }
    if (j?.error) throw new Error(j.error);
    return j;
  }
  const call = (name, args) => rpc(name, { p_token: token, ...args });
  const say = (el, e) => { el.textContent = e ? ERR[e.message] || (e.message === 'auth' ? 'انتهت الجلسة. سجّل دخولك من جديد' : 'صار خطأ. جرّب مرة تانية') : ''; };
  const net = m => { $('net').hidden = !m; $('net').textContent = m || ''; };

  let geo, topo;
  try { [geo, topo] = await Promise.all(['geo.json', 'land.json'].map(async f => (await fetch(f)).json())); }
  catch { net('ما قدرنا نحمّل الخريطة. سكّر الصفحة وافتحها من جديد.'); return; }
  const router = new Router(geo), lands = topojson.feature(topo, topo.objects.countries).features, album = Album(lands);
  if (MERSAL.mapbox) net('عم نفتح الخريطة…');
  const map = await MapboxMap($('map'), MERSAL.mapbox).catch(() => null) || AtlasMap($('map'), topo); net('');
  const cityLL = c => [c[4], c[3]];
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').trim();
  const index = geo.cities.map(c => [fold(c[0]), fold(c[1]), c]);
  const nearest = ll => geo.cities.reduce((b, c) => { const d = Route.dist(ll, cityLL(c)); return d < b[0] ? [d, c] : b; }, [Infinity, null]);

  // ---------- your own place: GPS only ----------
  const spotOf = ll => {
    const [d, c] = nearest(ll), f = lands.find(x => d3.geoContains(x, ll));
    return { place: d < 12 ? c[0] : `قرب ${c[0]}`, lon: +ll[0].toFixed(1), lat: +ll[1].toFixed(1), country: f ? f.id : c[2] };
  };
  const gps = (age = 0) => new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('gps'));
    navigator.geolocation.getCurrentPosition(p => ok(spotOf([p.coords.longitude, p.coords.latitude])), e => no(new Error(e.code === 1 ? 'gps_denied' : 'gps')), { enableHighAccuracy: true, timeout: 20000, maximumAge: age });
  });
  // Moves your address to where the device is now. True when it really changed.
  async function movePlace(age) {
    const v = await gps(age), moved = v.lat !== +S.me.lat || v.lon !== +S.me.lon || v.country !== S.me.country;
    if (moved || Date.now() - Date.parse(S.me.loc_at || 0) > 36e5) { await call('set_place', { p_place: v.place, p_lat: v.lat, p_lon: v.lon, p_country: v.country }); await sync(true); }
    return moved;
  }

  // ---------- destination picker for letters to yourself: search or map tap ----------
  let picking = null;
  function placeField(host, id, label, onset) {
    host.className += ' place-host';
    host.innerHTML = `<div class="place"><label for="${id}">${label}</label><input id="${id}" autocomplete="off" placeholder="ابحث عن مدينة"><ul class="sug" hidden></ul></div><div class="pickb"><button type="button" aria-pressed="false">حدّد عالخريطة</button></div>`;
    const input = host.querySelector('input'), sug = host.querySelector('ul'), bmap = host.querySelector('.pickb button');
    const f = { value: null };
    const stop = () => { if (picking === f) { picking = null; map.pick(null); caption(); } bmap.setAttribute('aria-pressed', 'false'); };
    f.stop = stop;
    f.set = (v, quiet) => { f.value = v; input.value = v ? v.place : ''; sug.hidden = true; stop(); if (!quiet) onset(v); };
    const atPoint = ll => { const [d, c] = nearest(ll); f.set({ place: d < 12 ? c[0] : `قرب ${c[0]}`, lon: +ll[0].toFixed(1), lat: +ll[1].toFixed(1) }); };
    input.oninput = () => {
      f.value = null; const q = fold(input.value); if (!q) { sug.hidden = true; return; }
      const hit = index.filter(x => x[0].startsWith(q) || x[1].startsWith(q)).concat(index.filter(x => !x[0].startsWith(q) && !x[1].startsWith(q) && (x[0].includes(q) || x[1].includes(q)))).slice(0, 7);
      sug.innerHTML = hit.map((x, i) => `<li><button type="button" data-i="${i}">${esc(x[2][0])}<small dir="ltr">${esc(x[2][1])}</small></button></li>`).join('') || '<li class="hint" style="padding:8px 10px">ما لقيناها. حدّدها عالخريطة.</li>';
      sug.hidden = false; sug.onclick = e => { const b = e.target.closest('button'); if (b) { const c = hit[b.dataset.i][2]; f.set({ place: c[0], lon: c[4], lat: c[3] }); } };
    };
    input.onkeydown = e => {
      const b = sug.querySelector('button');
      if (e.key === 'Enter' && !sug.hidden) { e.preventDefault(); b?.click(); } else if (e.key === 'ArrowDown' && !sug.hidden) { e.preventDefault(); b?.focus(); } else if (e.key === 'Escape') sug.hidden = true;
    };
    sug.onkeydown = e => { const li = e.target.closest('li'), n = e.key === 'ArrowDown' ? li.nextSibling : e.key === 'ArrowUp' ? li.previousSibling || input : null; if (n) { e.preventDefault(); (n.firstChild || n).focus(); } };
    host.addEventListener('focusout', e => { if (!host.contains(e.relatedTarget)) setTimeout(() => sug.hidden = true, 150); });
    bmap.onclick = () => { if (picking === f) return stop(); picking?.stop(); picking = f; bmap.setAttribute('aria-pressed', 'true'); caption('اضغط على المكان بالخريطة'); map.pick(atPoint); };
    return f;
  }
  const caption = t => { $('caption').hidden = !t; $('caption').textContent = t || ''; };
  const LL = p => [+p.lon, +p.lat];

  // ---------- map scenes ----------
  let anim = null;
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  function preview(plan, courier, a, b, keep) {
    anim = null;
    map.show([{ legs: plan.legs }], [{ at: LL(a), label: a.place }, { at: LL(b), label: b.place }]);
    if (!keep) map.fit(plan.legs.flatMap(l => l.p));
    const move = map.mover(), t0 = performance.now();
    const step = f => { const q = locate(plan.legs, f); move(q.at, Art.on(courier, q.kind)); };
    step(.5); if (!calm.matches) anim = t => step(((t - t0) / 14000 + .35) % 1);
  }
  let last = 0; const loop = t => { if (anim && t - last > 30 && !document.hidden) { last = t; anim(t); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  const progress = l => {
    if (l.arrived) return 1; const p = (now() - Date.parse(l.sent_at)) / 36e5 / l.hours;
    return Math.max(0, Math.min(l.fuzzy ? .97 : 1, l.fuzzy ? p / 1.25 : p));
  };
  let tickers = [];
  function showLetters(list, focus) {
    anim = null; const f = list.find(l => l.id === focus), on = f ? [f] : list;
    map.show(on.map(l => ({ legs: l.legs, faint: !f })), f ? ends(f) : []);
    const ms = on.map(l => [l, map.mover(!f && on.length > 1)]);
    const step = () => ms.forEach(([l, m]) => { const q = locate(l.legs, progress(l)); m(q.at, Art.on(l.courier, q.kind)); });
    step(); tickers = [step]; caption(on.length ? '' : 'ما في شي بالطريق هلق');
    if (on.length) map.fit(on.flatMap(l => l.legs.flatMap(g => g.p)));
  }
  const ends = l => { const p = l.legs; return [{ at: p[0].p[0], label: l.from_place }, { at: p[p.length - 1].p.slice(-1)[0], label: l.to_place }]; };

  // ---------- compose ----------
  const D = Object.assign({ to: null, self: null, courier: 'pigeon', cname: COURIERS.custom.name, cpath: 'air', mpath: 'mix', speed: 300, paper: 0, body: '' }, mem.get('draft'));
  if (!COURIERS[D.courier]) D.courier = 'pigeon';
  const save = () => mem.set('draft', D);
  $('body').value = D.body; $('o-name').value = D.cname;
  const toR = v => Math.log10(v / .1) / 7 * 100, fromR = r => +(.1 * 10 ** (r / 100 * 7)).toPrecision(2);
  $('o-speed').value = D.speed; $('o-range').value = toR(D.speed);
  const selfF = placeField($('self-place'), 'sp', 'وين بدك تستلمها؟', v => { D.self = v; save(); compose(); });
  $('sp').addEventListener('input', () => { D.self = null; save(); compose(true); });
  const dest = () => D.to === 'self' ? D.self : S?.people.find(p => p.id === D.to) || null;
  const planFor = (id, a, b) => router.plan(id, LL(a), LL(b), id === 'mail' ? { path: D.mpath } : id === 'custom' ? { path: D.cpath, speed: D.speed } : {});

  function people() {
    if (D.to !== 'self' && !S.people.some(p => p.id === D.to)) D.to = S.people[0]?.id || null;
    $('people').innerHTML = S.people.map(p => `<button data-to="${esc(p.id)}" aria-pressed="${D.to === p.id}">${esc(p.name)}<small>${esc(p.place)}${p.n ? `، ${count(+p.n, ['رسالة', 'رسالتين', 'رسائل', 'رسالة'])}` : ''}</small></button>`).join('') +
      `<button data-to="self" aria-pressed="${D.to === 'self'}">لنفسي<small>بمكان تاني</small></button><button data-to="add" aria-expanded="${!$('addform').hidden}">إضافة صديق<small>باسم المستخدم</small></button>`;
    $('self-place').hidden = D.to !== 'self';
  }
  $('people').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.to === 'add') { $('addform').hidden = !$('addform').hidden; if (!$('addform').hidden) $('add-handle').focus(); }
    else { D.to = b.dataset.to; $('addform').hidden = true; save(); }
    people(); compose();
  };
  $('addform').onsubmit = async e => {
    e.preventDefault(); say($('add-err'));
    try { const r = await call('add_contact', { p_handle: $('add-handle').value.trim().replace(/^@/, '') }); D.to = r.id; save(); $('add-handle').value = ''; $('addform').hidden = true; await sync(); people(); compose(); }
    catch (x) { say($('add-err'), x); }
  };
  $('couriers').innerHTML = Object.keys(COURIERS).map(id => `<button class="stamp" role="radio" data-c="${id}" style="--s:${Art.color(id)}"><span>${Art.svg(id)}</span><b>${COURIERS[id].name}</b><small></small></button>`).join('');
  $('couriers').onclick = e => { const b = e.target.closest('button'); if (b) { D.courier = b.dataset.c; save(); compose(); } };
  $('couriers').onkeydown = e => {
    const all = [...$('couriers').children], i = all.indexOf(e.target), d = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (d && i >= 0) { e.preventDefault(); const n = all[(i + d + 8) % 8]; n.focus(); n.click(); }
  };
  $('o-path').onclick = e => { const b = e.target.closest('button'); if (b) { D[D.courier === 'mail' ? 'mpath' : 'cpath'] = b.dataset.p; save(); compose(); } };
  $('o-name').oninput = e => { D.cname = e.target.value; save(); };
  let slow; const later = () => { clearTimeout(slow); slow = setTimeout(() => compose(true), 120); };
  $('o-range').oninput = e => { D.speed = fromR(+e.target.value); $('o-speed').value = D.speed; save(); later(); };
  $('o-speed').oninput = e => { const v = +e.target.value; if (v >= .1 && v <= 1e6) { D.speed = v; $('o-range').value = toR(v); save(); later(); } };
  $('o-speed').onchange = e => { e.target.value = D.speed; };
  $('body').oninput = e => { D.body = e.target.value; save(); };

  function papers() {
    const rank = S.me.rank || 0; if (D.paper > rank) D.paper = 0;
    $('papers').innerHTML = album.PAPERS.map((n, i) => `<button type="button" class="p${i}" data-paper="${i}" aria-pressed="${i === D.paper}" ${i > rank ? `disabled title="بينفتح مع رتبة ${album.RANKS[i][1]}"` : ''}>${n}${i > rank ? `<small>${km(album.RANKS[i][0])}</small>` : ''}</button>`).join('');
    $('body').className = 'p' + D.paper;
  }
  $('papers').onclick = e => { const b = e.target.closest('[data-paper]'); if (b) { D.paper = +b.dataset.paper; save(); papers(); } };
  // Cities near the route; the server secretly picks one to stamp the envelope.
  function via(p, a, b) {
    const pts = p.legs.flatMap(l => { const out = [], n = Math.max(1, Math.ceil(l.km / 120)); for (let i = 0; i <= n; i++) out.push(locate([l], i / n).at); return out; });
    const out = [];
    for (const c of geo.cities) { const ll = cityLL(c); if (c[0] !== a.place && c[0] !== b.place && pts.some(q => Math.abs(q[1] - ll[1]) < 1.5 && Route.dist(q, ll) < 140)) { out.push([c[0], c[2]]); if (out.length === 40) break; } }
    return out.length ? out : [[nearest(LL(a))[1][0], nearest(LL(a))[1][2]]];
  }

  let plan = null;
  function compose(keep) {
    if (!S || view !== 'write') return;
    const a = S.me, b = dest(), c = COURIERS[D.courier], opt = D.courier === 'mail' || D.courier === 'custom';
    for (const el of $('couriers').children) {
      const id = el.dataset.c, on = id === D.courier, p = b && planFor(id, a, b);
      el.setAttribute('aria-checked', on); el.tabIndex = on ? 0 : -1; el.lastChild.textContent = p ? span(p.hours, 1) : '';
    }
    $('opts').hidden = !opt; $('o-name-l').hidden = $('o-speed-l').hidden = D.courier !== 'custom';
    const cur = D.courier === 'mail' ? D.mpath : D.cpath;
    $('o-path').innerHTML = (D.courier === 'mail' ? ['mix', 'land', 'sea', 'air'] : ['land', 'sea', 'air']).map(p => `<button type="button" data-p="${p}" aria-pressed="${p === cur}">${PATHS[p]}</button>`).join('');
    plan = b && planFor(D.courier, a, b);
    if (!plan) {
      $('summary').innerHTML = `<p style="grid-column:1/3">${esc(c.note)}. ${b ? 'ما لقينا طريق لهون.' : 'اختار لمين الرسالة لنحسب الطريق.'}</p>`;
      anim = null; map.show([], [{ at: LL(a), label: a.place }]); if (!keep) map.fit([LL(a)].flatMap(p => [[p[0] - 18, p[1] - 10], [p[0] + 18, p[1] + 10]])); return;
    }
    const h = plan.hours, eta = c.fuzzy ? `بين ${esc(when(now() + h * .8 * 36e5))} و${esc(when(now() + h * 1.6 * 36e5))}` : `بتوصل ${esc(when(now() + h * 36e5))}`;
    $('summary').innerHTML = `<strong>${c.fuzzy ? 'حوالي ' : ''}${span(h)}</strong><p>${km(plan.km)}، ${esc(a.place)} ← ${esc(b.place)}</p><p style="grid-column:1/3">${eta}. ${D.courier === 'custom' ? '' : esc(c.note)}</p>` +
      `<ol id="legs" aria-label="مراحل الطريق">${plan.legs.map(l => `<li class="${l.k}" style="flex:${Math.max(l.h / h, .012)}" title="${KIND[l.k]}: ${span(l.h)}">${l.h / h > .16 ? KIND[l.k] + ' ' + span(l.h, 1) : ''}</li>`).join('')}</ol>`;
    preview(plan, D.courier, a, b, keep);
  }
  $('send').onclick = async () => {
    say($('w-err')); const b = dest(), body = $('body').value.trim(), er = t => { $('w-err').textContent = t; };
    if (!b) return er(D.to === 'self' ? 'اختار المكان يلي بدك تستلمها فيه' : 'اختار لمين الرسالة');
    if (!body) { er(ERR.empty); return $('body').focus(); }
    $('send').disabled = true; $('send').textContent = 'عم نتأكد من مكانك…';
    try {
      let moved = false;
      try { moved = await movePlace(6e4); }
      catch (x) { if (!/^gps/.test(x.message) || x.message === 'gps_denied' || Date.now() - Date.parse(S?.me.loc_at || 0) > 864e5) throw x; } // no signal: today's fix still counts
      if (moved) { compose(); er(`صرت بـ ${S.me.place}، فتغيّر الطريق والوقت. اضغط إرسال مرة تانية.`); return; }
      const p = planFor(D.courier, S.me, b); if (!p) return er(ERR.legs); if (p.hours > 87600) return er(ERR.hours);
      $('send').textContent = 'عم تنطلق…';
      const r = await call('send_letter', { p_to: D.to === 'self' ? null : b.id, p_to_place: b.place, p_body: body, p_courier: D.courier, p_title: D.courier === 'custom' ? D.cname.trim() || COURIERS.custom.name : COURIERS[D.courier].name, p_speed: D.courier === 'custom' ? D.speed : null, p_legs: p.legs.map(l => ({ ...l, h: +l.h.toFixed(4) })), p_hours: p.hours, p_paper: D.paper, p_via: D.to === 'self' ? null : via(p, S.me, b) });
      D.body = $('body').value = ''; save(); current = r.id; await sync().catch(() => {}); location.hash = 'transit';
      if (r.gifts?.length) party_(r.gifts, 'خلّصت مهمة الأسبوع!');
    } catch (x) { say($('w-err'), x); }
    finally { $('send').disabled = false; $('send').textContent = 'ابعت الرسالة'; }
  };

  // ---------- lists ----------
  const moving = () => S.letters.filter(l => !l.arrived), got = () => S.letters.filter(l => l.arrived && l.to_me), done = () => S.letters.filter(l => l.arrived && !l.to_me);
  const head = l => `${Art.svg(l.courier).replace('<svg', `<svg style="--s:${Art.color(l.courier)}"`)}`;
  const party = l => l.mine && l.to_me ? 'من نفسي لنفسي' : l.mine ? `إلى ${esc(l.other)}` : `من ${esc(l.other)}`;
  const left = l => {
    if (l.fuzzy) return 'بتوصل وقت البحر بيريد';
    const h = (Date.parse(l.arrives_at) - now()) / 36e5; return h > 0 ? `باقي ${span(h)}` : 'عم توصل…';
  };
  const spot = l => { const q = locate(l.legs, progress(l)), c = nearest(q.at)[1][0]; return (q.kind === 'wait' ? 'بالفرز قرب ' : { sea: 'بالبحر، أقرب مدينة ', air: 'بالجو، أقرب مدينة ', land: 'عالطريق قرب ' }[q.kind]) + c; };
  function renderTransit() {
    const L = moving(); if (!L.some(l => l.id === current)) current = null;
    $('transit').innerHTML = L.map(l => `<article class="letter"><button class="lt" data-focus="${esc(l.id)}" aria-pressed="${l.id === current}">${head(l)}<div><b>${party(l)}</b><span>${esc(l.title)}، ${esc(l.from_place)} ← ${esc(l.to_place)}</span></div></button><div class="bar"><i data-bar="${esc(l.id)}"></i></div><div class="foot"><span data-left="${esc(l.id)}"></span></div><div data-spot="${esc(l.id)}" class="hint"></div></article>`).join('') ||
      '<p class="empty">ما في رسائل بالطريق. اكتب وحدة واختار مين بيوصّلها، وبتشوفها عم تمشي عالخريطة.</p>';
    tickList(); if (view === 'transit') showLetters(L, current);
  }
  function tickList() {
    for (const l of moving()) { const g = k => document.querySelector(`[data-${k}="${CSS.escape(l.id)}"]`); if (!g('bar')) continue; g('bar').style.width = progress(l) * 100 + '%'; g('left').textContent = left(l); g('spot').textContent = spot(l); }
  }
  // Two taps instead of a dialog: the button asks, then acts.
  const twice = (b, ask) => { if (b.dataset.sure) return true; const t = b.textContent; b.dataset.sure = 1; b.textContent = ask; setTimeout(() => { delete b.dataset.sure; b.textContent = t; }, 4000); return false; };
  $('transit').onclick = e => {
    const f = e.target.closest('[data-focus]');
    if (f) { current = current === f.dataset.focus ? null : f.dataset.focus; renderTransit(); }
  };
  const opened = new Set(), gifts = new Map();
  function renderInbox() {
    const card = l => {
      const open = opened.has(l.id), fresh = l.to_me && !l.opened_at, id = esc(l.id);
      const st = l.to_me ? `وصلت ${esc(when(Date.parse(l.arrives_at)))}` : l.opened_at ? `انفتحت ${esc(when(Date.parse(l.opened_at)))}` : `وصلت ${esc(when(Date.parse(l.arrives_at)))}، لسا ما انفتحت`;
      return `<article class="letter"><button class="lt${fresh ? ' new-mail' : ''}" data-open="${id}" aria-expanded="${open}">${head(l)}<div><b>${party(l)}</b><span>${esc(l.title)} من ${esc(l.from_place)}، ${km(l.legs.reduce((s, g) => s + g.km, 0))}</span><span>${st}</span></div></button>${open ? `<div class="page p${+l.paper || 0}" dir="auto">${esc(l.body)}</div>${gifts.has(l.id) ? `<p class="lead">إجا مع الرسالة:</p><div class="gifts">${gifts.get(l.id).map(g => album.stamp(g, g.new ? 'new' : '')).join('')}</div>` : l.road ? `<div class="gifts">${album.stamp({ key: `r:${l.road.c}:${l.road.n}`, n: 1, rarity: +l.road.r || 0 })}</div>` : ''}<div class="foot">${l.to_me && !l.mine ? `<button class="link" data-reply="${esc(l.other_id)}">ردّ عليها</button>` : '<span></span>'}<button class="link" data-del="${id}">احذفها من عندي</button></div>` : ''}</article>`;
    };
    $('inbox').innerHTML = got().map(card).join('') || '<p class="empty">صندوقك فاضي. أول رسالة بتوصلك بتلاقيها هون.</p>';
    $('sent').innerHTML = done().map(card).join(''); $('sent-h').hidden = !done().length;
    if (view === 'inbox') { const l = S.letters.find(x => opened.has(x.id) && x.id === current && x.arrived) || got()[0]; if (l) { showLetters([l], l.id); caption(''); } else { anim = null; tickers = []; map.show([], [{ at: LL(S.me), label: S.me.place }]); caption(''); } }
  }
  $('inbox').onclick = $('sent').onclick = async e => {
    const o = e.target.closest('[data-open]'), r = e.target.closest('[data-reply]'), d = e.target.closest('[data-del]');
    try {
      if (o) {
        const l = S.letters.find(x => x.id === o.dataset.open); if (!l) return;
        if (opened.has(l.id)) { opened.delete(l.id); return renderInbox(); }
        if (l.body == null) { const r = await call('open_letter', { p_id: l.id }); l.body = r.body; l.road = r.road; l.opened_at = new Date(now()).toISOString(); if (r.gifts?.length) gifts.set(l.id, r.gifts); setTimeout(pull, 300); }
        opened.add(l.id); current = l.id; renderInbox(); badges();
      }
      if (r) { if (!S.people.some(p => p.id === r.dataset.reply)) return net('هالشخص مو من جهات اتصالك'); D.to = r.dataset.reply; save(); location.hash = 'write'; }
      if (d && twice(d, 'أكيد؟')) { await call('remove_letter', { p_id: d.dataset.del }); await sync(); }
    } catch (x) { net(ERR[x.message] || ERR.net); }
  };
  function badges() {
    const n = got().filter(l => !l.opened_at).length; $('n-inbox').textContent = n || ''; $('n-transit').textContent = moving().length || '';
    document.title = (n ? `(${n}) ` : '') + 'مرسال'; $('n-album').textContent = fresh().length || ''; $('who').innerHTML = `${esc(S.me.name)}<br>${esc(S.me.place)}`;
  }

  // ---------- account ----------
  let mode = 'signup';
  // ---------- Google: Supabase checks it, then db/004_google.sql turns it into a normal session ----------
  let googleOn = false, googleJwt = null;
  const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  async function google(link, err) {
    try {
      const v = b64(crypto.getRandomValues(new Uint8Array(32))), c = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
      const back = native ? 'app.mersal://auth' : new URL('./', location.href.split(/[?#]/)[0]).href;
      mem.set('oauth', { v, link }); // PKCE: the code that comes back is useless without v
      const u = `${MERSAL.url}/auth/v1/authorize?` + new URLSearchParams({ provider: 'google', redirect_to: back, code_challenge: c, code_challenge_method: 's256', prompt: 'select_account' });
      if (native) native.browse(u); else location.assign(u);
    } catch { say(err, new Error('google')); }
  }
  async function googleBack(q) {
    const o = mem.get('oauth'); mem.set('oauth', null);
    if (!o || (token && !o.link)) return;
    const err = o.link ? $('g-err') : $('a-err');
    try {
      if (!q.get('code')) { if (/access_denied/.test(q.get('error'))) return; throw new Error('google'); }
      let r; try { r = await fetch(`${MERSAL.url}/auth/v1/token?grant_type=pkce`, { method: 'POST', headers: { apikey: MERSAL.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ auth_code: q.get('code'), code_verifier: o.v }) }); } catch { throw new Error('net'); }
      const jwt = r.ok && (await r.json()).access_token; if (!jwt) throw new Error('google');
      if (o.link) { if (token) await rpc('google_login', { p_token: token }, jwt); return; }
      const l = await rpc('google_login', {}, jwt);
      if (l.token) return await enter(l.token);
      setMode('google'); googleJwt = jwt; if (!$('a-name').value) $('a-name').value = l.name || '';
    } catch (x) { say(err, x); }
  }
  async function enter(t) { token = t; mem.set('token', t); await sync(); history.replaceState(null, '', '#write'); go(); native?.session(token, MERSAL.url, MERSAL.key); }
  document.querySelector('#a-google .google').onclick = () => google(false, $('a-err'));
  document.querySelector('#m-google .google').onclick = () => google(true, $('g-err'));
  $('a-google-stop').onclick = () => setMode('signup');
  // The buttons show only once Google is switched on in Supabase.
  fetch(`${MERSAL.url}/auth/v1/settings`, { headers: { apikey: MERSAL.key } }).then(r => r.json()).then(s => { googleOn = !!s.external?.google; $('a-google').hidden = !googleOn || mode === 'google' || mode === 'reset'; if (view === 'me') ways(); }, () => {});
  async function ways() {
    let w; try { w = await call('login_ways'); } catch { return; }
    $('to-admin').hidden = !w.admin; $('codebox').hidden = !w.pass; $('d-pass-t').textContent = w.pass ? 'كلمة السر للتأكيد' : 'اكتب اسم المستخدم تبعك للتأكيد'; $('d-pass').type = w.pass ? 'password' : 'text';
    $('m-google').hidden = !w.google && !googleOn; $('m-google-on').hidden = !w.google; document.querySelector('#m-google .google').hidden = w.google;
  }
  let here = null;
  $('a-gps').onclick = async () => {
    say($('a-err')); $('a-gps').disabled = true; $('a-where').textContent = 'عم ندوّر على مكانك…';
    try { here = await gps(6e5); $('a-where').textContent = `إنت بـ ${here.place}، ${album.country(here.country)}`; anim = null; caption(''); map.show([], [{ at: LL(here), label: here.place }]); map.fit([[here.lon - 12, here.lat - 7], [here.lon + 12, here.lat + 7]]); }
    catch (x) { $('a-where').textContent = ''; say($('a-err'), x); }
    $('a-gps').disabled = false;
  };
  document.querySelector('#v-auth .seg').onclick = e => {
    const b = e.target.closest('button'); if (b) setMode(b.dataset.auth);
  };
  function setMode(m) {
    mode = m; say($('a-err')); const tab = m === 'signup' || m === 'google' ? 'signup' : 'login', reset = m === 'reset', g = m === 'google';
    if (!g) googleJwt = null; $('a-google').hidden = !googleOn || g || reset; $('a-google-new').hidden = !g; $('a-pass-row').hidden = $('a-code-hint').hidden = g;
    document.querySelectorAll('[data-auth]').forEach(x => x.setAttribute('aria-pressed', x.dataset.auth === tab));
    document.querySelectorAll('#authform .new').forEach(x => x.hidden = tab !== 'signup');
    $('a-code-row').hidden = $('a-reset-hint').hidden = !reset; $('a-forgot').hidden = m !== 'login'; $('a-pass').value = '';
    $('a-pass-t').textContent = reset ? 'كلمة السر الجديدة' : 'كلمة السر';
    $('a-pass').autocomplete = m === 'login' ? 'current-password' : 'new-password'; $('a-go').textContent = { login: 'ادخل', signup: 'افتح صندوق بريدي', google: 'افتح صندوق بريدي', reset: 'غيّر كلمة السر' }[m];
  }
  $('a-reset').onclick = () => { setMode('reset'); $(($('a-handle').value ? 'a-code' : 'a-handle')).focus(); };
  const codeText = $('code-t').textContent;
  function showCode(c, t) { $('code-t').textContent = t || codeText; $('code-v').textContent = c; $('code').showModal(); }
  $('code').oncancel = e => e.preventDefault();
  $('code-ok').onclick = () => { $('code').close(); $('code-v').textContent = ''; };
  $('code-copy').onclick = async () => { try { await navigator.clipboard.writeText($('code-v').textContent); $('code-copy').textContent = 'انتسخ'; } catch { getSelection().selectAllChildren($('code-v')); $('code-copy').textContent = 'محدّد، انسخو'; } setTimeout(() => $('code-copy').textContent = 'انسخو', 2000); };
  $('codeform').onsubmit = async e => { e.preventDefault(); say($('c-err')); try { const r = await call('new_code', { p_pass: $('c-pass').value }); $('c-pass').value = ''; showCode(r.code); await sync(); renderMe(); } catch (x) { say($('c-err'), x); } };
  $('authform').onsubmit = async e => {
    e.preventDefault(); say($('a-err')); const hd = $('a-handle').value.trim().toLowerCase(), pw = $('a-pass').value, er = t => { $('a-err').textContent = t; };
    if (mode === 'signup' || mode === 'google') {
      if (!$('a-name').value.trim()) return er('اكتب اسمك'); if (!/^[a-z0-9_]{3,20}$/.test(hd)) return er(ERR.bad_handle);
      if (mode === 'signup') { if (pw.length < 8) return er(ERR.bad_pass); if (new TextEncoder().encode(pw).length > 72) return er('كلمة السر طويلة كتير'); } if (!here) return er('اضغط «حدّد مكاني» أول شي');
    }
    if (mode === 'reset') { if (!$('a-code').value.trim()) return er('اكتب رمز الاسترجاع'); if (pw.length < 8) return er(ERR.bad_pass); if (new TextEncoder().encode(pw).length > 72) return er('كلمة السر طويلة كتير'); }
    $('a-go').disabled = true;
    try {
      const v = here, r = mode === 'google' ? await rpc('google_signup', { p_handle: hd, p_name: $('a-name').value.trim(), p_place: v.place, p_lat: v.lat, p_lon: v.lon, p_country: v.country }, googleJwt) : mode === 'reset' ? await rpc('reset_pass', { p_handle: hd, p_code: $('a-code').value, p_pass: pw }) : mode === 'login' ? await rpc('login', { p_handle: hd, p_pass: pw }) : await rpc('signup', { p_handle: hd, p_name: $('a-name').value.trim(), p_pass: pw, p_place: v.place, p_lat: v.lat, p_lon: v.lon, p_country: v.country });
      $('a-pass').value = $('a-code').value = ''; if (r.code) showCode(r.code); if (mode === 'reset' || mode === 'google') setMode('login'); await enter(r.token);
    } catch (x) { say($('a-err'), x); }
    $('a-go').disabled = false;
  };
  function drop() { token = null; S = null; mem.set('token', null); mem.set('draft', null); mem.set('known', null); news.clear(); gifts.clear(); Object.assign(D, { to: null, self: null, paper: 0, body: '' }); $('body').value = ''; opened.clear(); native?.session('', '', ''); $('who').textContent = ''; document.title = 'مرسال'; go(); }
  $('logout').onclick = async () => { try { await call('logout'); } catch (x) { if (x.message === 'net') return net(ERR.net); } if (token) drop(); };
  $('meform').onsubmit = async e => {
    e.preventDefault(); const n = $('m-name').value.trim(); say($('m-err')); if (!n) return $('m-err').textContent = 'اكتب اسمك';
    try { await call('set_name', { p_name: n }); await sync(); $('m-save').textContent = 'انحفظ'; setTimeout(() => $('m-save').textContent = 'احفظ الاسم', 2000); } catch (x) { say($('m-err'), x); }
  };
  $('m-gps').onclick = async () => {
    say($('m-err')); $('m-gps').disabled = true;
    try { await movePlace(0); renderMe(); } catch (x) { say($('m-err'), x); }
    $('m-gps').disabled = false;
  };
  const renderMe = () => { $('code-state').textContent = S.me.code ? 'عندك رمز محفوظ. إذا طلّعت واحد جديد، القديم بيبطل.' : 'ما عندك رمز لسا. طلّع واحد هلق، لأن بدونو ما فيك ترجّع حسابك إذا نسيت كلمة السر.'; $('codebox').open = !S.me.code; $('m-where').textContent = `${S.me.place}${S.me.country ? '، ' + album.country(S.me.country) : ''}`; anim = null; map.show([], [{ at: LL(S.me), label: S.me.place }]); map.fit([[+S.me.lon - 12, +S.me.lat - 7], [+S.me.lon + 12, +S.me.lat + 7]]); };
  $('invite').onclick = async () => {
    const t = `راسلني على مرسال، رسايل بتسافر المسافة الحقيقية. اسمي هونيك ${S.me.handle}\nhttps://vocuslocus.github.io/mersal/?add=${S.me.handle}`;
    if (native?.share) return native.share(t);
    try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); $('invite').textContent = 'انتسخت الدعوة'; setTimeout(() => $('invite').textContent = 'ادعي صديق', 2000); } } catch {}
  };
  $('delform').onsubmit = async e => { e.preventDefault(); say($('d-err')); try { await call('delete_me', { p_pass: $('d-pass').value }); $('d-pass').value = ''; drop(); } catch (x) { say($('d-err'), x); } };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(S.me.handle); $('copy').textContent = 'انتسخ'; } catch { getSelection().selectAllChildren($('m-handle')); $('copy').textContent = 'محدّد، انسخو'; } setTimeout(() => $('copy').textContent = 'انسخو', 2000); };
  $('m-people').onclick = async e => { const b = e.target.closest('[data-block]'); if (b && twice(b, 'أكيد؟ ما رح توصلك رسائلو')) try { await call('block_contact', { p_id: b.dataset.block }); await sync(); renderPeople(); } catch (x) { net(ERR[x.message] || ERR.net); } };
  const renderPeople = () => { $('m-people').innerHTML = S.people.map(p => `<div class="person"><span>${esc(p.name)} <small><bdi>${esc(p.handle)}</bdi>، ${esc(p.place)}</small>${p.n ? `<br><small>جسركم: ${count(+p.n, ['رسالة', 'رسالتين', 'رسائل', 'رسالة'])}، ${km(p.km)}</small>` : ''}</span><button class="link" data-block="${esc(p.id)}">احظرو</button></div>`).join('') || '<p class="empty">ما ضفت حدا لسا. عطي اسم المستخدم تبعك لصحابك، أو ضيفهم من صفحة «اكتب».</p>'; };

  // ---------- admin ----------
  async function renderAdmin() {
    say($('ad-err'));
    try {
      const r = await call('admin_state', { p_q: $('ad-q').value.trim() });
      $('ad-stats').innerHTML = [['حسابات', r.users], ['جداد هالأسبوع', r.fresh], ['بعتو هالأسبوع', r.active], ['موقوفين', r.banned], ['رسائل', r.letters], ['بالطريق', r.moving], ['آخر 24 ساعة', r.today]].map(([t, n]) => `<div><dt>${t}</dt><dd>${(+n).toLocaleString('en')}</dd></div>`).join('');
      $('ad-list').innerHTML = r.list.map(u => `<div class="person"><span>${esc(u.name)} <small><bdi>${esc(u.handle)}</bdi>${u.country ? `، ${esc(album.country(u.country))}` : ''}</small><br><small>${u.banned ? '<b class="off">موقوف</b>، ' : ''}${count(+u.sent, ['رسالة', 'رسالتين', 'رسائل', 'رسالة'])}، من ${new Date(u.created_at).toLocaleDateString('en-GB')}</small></span>${u.admin ? '<small>أدمن</small>' : `<span class="acts"><button class="link" data-code="${esc(u.id)}" data-h="${esc(u.handle)}">رمز استرجاع</button><button class="link" data-ban="${esc(u.id)}" data-on="${u.banned ? '' : 1}">${u.banned ? 'فعّلو' : 'وقّفو'}</button></span>`}</div>`).join('') || '<p class="empty">ما في حساب بهالاسم.</p>';
    } catch (x) { $('ad-stats').innerHTML = $('ad-list').innerHTML = ''; say($('ad-err'), x); }
  }
  $('ad-form').onsubmit = e => { e.preventDefault(); renderAdmin(); };
  $('ad-list').onclick = async e => {
    const c = e.target.closest('[data-code]'), b = e.target.closest('[data-ban]');
    try {
      if (c && twice(c, 'أكيد؟ القديم بيبطل')) { const r = await call('admin_code', { p_id: c.dataset.code }); showCode(r.code, `رمز لحساب ${c.dataset.h}. ابعتو لصاحب الحساب بس، وما رح يظهر مرة تانية.`); }
      if (b && twice(b, 'أكيد؟')) { await call('admin_ban', { p_id: b.dataset.ban, p_on: !!b.dataset.on }); await renderAdmin(); }
    } catch (x) { say($('ad-err'), x); }
  };

  // ---------- album ----------
  const known = () => new Set(mem.get('known') || []), fresh = () => { const k = known(); return (S?.stamps || []).filter(s => !k.has(s.key)); };
  function party_(list, title) { $('toast').innerHTML = `<b>${esc(title)}</b><div class="gifts">${list.map(g => album.stamp(g, 'new')).join('')}</div>`; $('toast').hidden = false; clearTimeout(party_.t); party_.t = setTimeout(() => $('toast').hidden = true, 6000); }
  $('toast').onclick = () => { $('toast').hidden = true; };
  let news = new Set();
  function renderAlbum() {
    news = new Set([...news, ...fresh().map(s => s.key)]); mem.set('known', S.stamps.map(s => s.key)); $('n-album').textContent = '';
    const has = new Map(S.stamps.map(s => [s.key, s])), of = t => S.stamps.filter(s => s.key.startsWith(t + ':')), draw = s => album.stamp(s, news.has(s.key) ? 'new' : '');
    const r = S.me.rank || 0, k = +S.me.km || 0, a = album.RANKS[r], b = album.RANKS[r + 1], m = album.MISSIONS[S.mission] || album.MISSIONS[0], done = of('w').some(s => s.key.startsWith(`w:${S.week}:`));
    const d = new Date(now()), left = ((8 - (d.getUTCDay() || 7)) * 24 - d.getUTCHours()) || 1;
    const sec = (t, sub, html, none) => `<h2>${t} <small>${sub}</small></h2>${html ? `<div class="gifts">${html}</div>` : `<p class="empty">${none}</p>`}`;
    $('album').innerHTML = `<div class="rank"><p>رتبتك</p><h2>${a[1]}</h2><strong>${km(k)}</strong>${b ? `<div class="bar"><i style="width:${Math.min(100, (k - a[0]) / (b[0] - a[0]) * 100)}%"></i></div><p>باقي ${km(b[0] - k)} لرتبة «${b[1]}» وورق «${album.PAPERS[r + 1]}»</p>` : '<p>وصلت لأعلى رتبة</p>'}</div>
      <div class="mission${done ? ' done' : ''}"><div><b>${done ? 'خلّصت مهمة الأسبوع' : 'مهمة الأسبوع'}</b><p>${m[0]}</p><small>${done ? 'المهمة الجاية بعد' : 'الطابع المحدود بيخلص بعد'} ${span(left, 1)}</small></div>${done ? draw(of('w').find(s => s.key.startsWith(`w:${S.week}:`))) : '<button id="do-mission">يلا</button>'}</div>` +
      sec('إنجازات', `${of('s').length} من ${Object.keys(album.SPECIAL).length}`, Object.keys(album.SPECIAL).map(x => has.has('s:' + x) ? draw(has.get('s:' + x)) : album.stamp({ key: 's:' + x }, 'locked').replace('<small></small>', `<small>${album.SPECIAL[x][1]}</small>`)).join('')) +
      sec('الوسائل', `${of('c').length} من ${Object.keys(COURIERS).length}`, Object.keys(COURIERS).map(x => has.has('c:' + x) ? draw(has.get('c:' + x)) : album.stamp({ key: 'c:' + x, n: 0 }, 'locked')).join('')) +
      sec('دول', `${of('k').length} من ${album.total}`, of('k').map(draw).join(''), 'كل رسالة بينك وبين صديق بتعطيك طابع دولتو.') +
      sec('مدن عالطريق', of('r').length || '', of('r').map(draw).join(''), 'كل رسالة بتجيب معها طابع مفاجأة من مدينة مرقت جنبها. في منها نادر وفي ذهبي.') +
      (of('w').length ? sec('إصدارات أسبوعية', of('w').length, of('w').map(draw).join('')) : '') +
      '<p class="hint">الطوابع والكيلومترات بتنحسب لما تنفتح الرسالة، إلك ولصديقك. الرسائل لنفسك ما بتنحسب، و«بساط الريح» ما بيزيد كيلومترات.</p>';
    if (!done) $('do-mission').onclick = () => { if (m[1]) D.courier = m[1]; if (D.to === 'self') D.to = null; save(); location.hash = 'write'; };
    anim = null; const cs = of('k').map(s => lands.find(f => f.id === s.key.slice(2))).filter(Boolean).map(f => d3.geoCentroid(f));
    map.show([], cs.map(at => ({ at, label: '' }))); map.fit(cs.length ? cs.concat([LL(S.me)]) : [[+S.me.lon - 25, +S.me.lat - 14], [+S.me.lon + 25, +S.me.lat + 14]]); caption(cs.length ? 'الدول يلي عندك طوابعها' : '');
  }

  // ---------- data ----------
  // Legs come from other people's clients: keep only well-formed numbers.
  const clean = l => {
    const ok = Array.isArray(l.legs) ? l.legs.filter(g => g && KIND[g.k] && Array.isArray(g.p) && g.p.length && g.p.length < 2000).map(g => ({ k: g.k, h: Math.max(0, +g.h || 0), km: Math.max(0, +g.km || 0), p: g.p.map(q => [Math.max(-180, Math.min(180, +q?.[0] || 0)), Math.max(-80, Math.min(80, +q?.[1] || 0))]) })) : [];
    return { ...l, courier: COURIERS[l.courier] ? l.courier : 'mail', legs: ok.length ? ok : [{ k: 'wait', h: 1, km: 0, p: [[0, 0]] }] };
  };
  let busy = null, seen = '';
  async function sync(force) {
    if (force && busy) await busy.catch(() => {});
    return busy = busy || (async () => {
      const t = Date.now(), r = await call('my_state', { p_sig: S?.sig ?? null }); if (!token) return;
      skew = Date.parse(r.now) - (t + Date.now()) / 2; if (r.same) return net(''); r.letters = r.letters.map(clean);
      S = r; net(''); badges(); const sig = JSON.stringify([r.people, r.me, r.letters.map(l => [l.id, l.arrived, l.opened_at]), r.stamps.map(x => [x.key, x.n])]);
      if (sig !== seen) { seen = sig; if (view === 'transit') renderTransit(); if (view === 'inbox') renderInbox(); if (view === 'album') renderAlbum(); if (view === 'write') { people(); papers(); compose(true); } }
    })().finally(() => busy = null);
  }
  const pull = () => { if (token && !document.hidden) sync().catch(x => { if (x.message === 'net') net('ما في اتصال بالخادم. عم نجرّب من جديد…'); }); };
  setInterval(pull, 30000); document.addEventListener('visibilitychange', pull);
  let asked = 0;
  setInterval(() => {
    if (!S || document.hidden) return; if (view === 'transit') { tickList(); tickers.forEach(f => f()); }
    if (S.letters.some(l => !l.arrived && l.arrives_at && Date.parse(l.arrives_at) < now()) && Date.now() - asked > 4000) { asked = Date.now(); pull(); }
  }, 1000);

  // ---------- views ----------
  function go() {
    picking?.stop(); caption(''); tickers = []; anim = null;
    const h = location.hash.slice(1); view = !token || !S ? 'auth' : ['write', 'transit', 'inbox', 'album', 'me', 'admin'].includes(h) ? h : 'write';
    for (const v of ['auth', 'write', 'transit', 'inbox', 'album', 'me', 'admin']) $('v-' + v).hidden = v !== view;
    $('nav').hidden = view === 'auth'; document.querySelectorAll('#nav a').forEach(a => a.hash === '#' + (view === 'admin' ? 'me' : view) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); $('panel').scrollTop = 0;
    if (view === 'auth') {
      const c = n => { const x = geo.cities.find(c => c[1] === n); return { place: x[0], lon: x[4], lat: x[3] }; }, a = c('Beirut'), b = c('Lisbon');
      preview(router.plan('bottle', LL(a), LL(b)), 'bottle', a, b); caption('مثال: قنينة من بيروت إلى لشبونة');
    }
    if (view === 'write') { const add = mem.get('add'); if (add) { mem.set('add', null); if (add !== S.me.handle && !S.people.some(p => p.handle === add)) { $('addform').hidden = false; $('add-handle').value = add; } } people(); papers(); if (D.self) selfF.set(D.self, true); compose(); }
    if (view === 'transit') renderTransit();
    if (view === 'inbox') renderInbox();
    if (view === 'album') renderAlbum();
    if (view === 'admin') renderAdmin();
    if (view === 'me') { $('to-admin').hidden = true; ways(); $('m-name').value = S.me.name; renderMe(); $('m-handle').textContent = S.me.handle; renderPeople(); }
  }
  addEventListener('hashchange', go);
  // On phones the map steps aside while the keyboard is up.
  // Bring the map back a moment after typing ends, or the layout moves under the finger and the tap is lost.
  const typing = e => {
    clearTimeout(typing.t); const on = e.type === 'focusin' && e.target.matches('textarea,#add-handle,#a-name,#a-handle,#a-pass,#a-code,#c-pass,#d-pass,#ad-q');
    if (on) document.body.classList.add('typing'); else typing.t = setTimeout(() => document.body.classList.remove('typing'), 300);
  };
  document.addEventListener('focusin', typing); document.addEventListener('focusout', typing);
  window.mersalRefresh = pull;

  const query = new URLSearchParams(location.search), invited = query.get('add')?.toLowerCase(), back = query.has('code') || query.has('error');
  if (invited || back) { if (/^[a-z0-9_]{3,20}$/.test(invited || '')) mem.set('add', invited); history.replaceState(null, '', location.pathname + location.hash); }
  if (token) {
    native?.session(token, MERSAL.url, MERSAL.key); net('عم نفتح الصندوق…');
    for (let i = 0; token && !S; i++) { try { await sync(); } catch (x) { if (x.message === 'net') { net('ما في اتصال بالخادم. عم نجرّب من جديد…'); await new Promise(r => setTimeout(r, Math.min(15000, 2000 * (i + 1)))); } } }
  }
  if (back) { net('عم نكمّل الدخول بـ Google…'); if (S && mem.get('oauth')?.link) location.replace('#me'); }
  if (!back && !token) net(''); go();
  if (back) { await googleBack(query); net(''); if (view === 'me') ways(); }
  // Follow the traveller quietly, but only where location is already allowed.
  if (S) { const st = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null); if (st?.state === 'granted') movePlace(6e5).catch(() => {}); }
  if ('serviceWorker' in navigator && !native) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
