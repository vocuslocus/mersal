// Two people exchange letters against test/dev-server.js.
// BASE=http://localhost:8123 node test/e2e.js [screenshot-dir]
const { chromium } = require('playwright'), assert = require('assert'), dir = process.argv[2];
(async () => {
  const b = await chromium.launch(), base = process.env.BASE || 'http://localhost:8123', tag = Date.now().toString(36), errs = [], codes = {};
  const open = async (vp, o = {}) => { const c = await b.newContext({ viewport: vp, locale: 'ar', reducedMotion: 'reduce', permissions: ['geolocation'], ...o }), p = await c.newPage(); p.setDefaultTimeout(10000); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text())); await p.goto(base); return p; };
  const shot = (p, n) => dir && p.screenshot({ path: `${dir}/${n}.png` });
  const join = async (p, name, handle, city) => {
    await p.fill('#a-name', name); await p.fill('#a-handle', handle); await p.fill('#a-pass', 'correct-horse'); await p.context().setGeolocation(city); await p.click('#a-gps'); await p.waitForFunction(() => document.querySelector('#a-where').textContent.startsWith('إنت')); await p.click('#a-go'); await p.waitForSelector('#code[open]'); codes[handle] = await p.textContent('#code-v'); await p.waitForTimeout(300); await shot(p, 'code'); await p.click('#code-ok'); await p.waitForSelector('#v-write:not([hidden])');
  };
  const [A, B] = await Promise.all([open({ width: 1240, height: 860 }), open({ width: 390, height: 844 }, { hasTouch: true })]);
  await A.waitForSelector('#v-auth:not([hidden])'); await A.waitForTimeout(400); await shot(A, 'auth'); await shot(B, 'auth-m');
  await Promise.all([join(A, 'ليلى', 'laila_' + tag, { latitude: 33.51, longitude: 36.29 }), join(B, 'سامي <b>x</b>', 'sami_' + tag, { latitude: 52.52, longitude: 13.4 })]);

  await A.click('[data-to=add]'); await A.fill('#add-handle', 'nobody_x'); await A.click('#addform button'); await A.waitForFunction(() => document.querySelector('#add-err').textContent);
  await A.fill('#add-handle', 'sami_' + tag); await A.click('#addform button'); await A.waitForSelector('#people [aria-pressed=true]:has-text("سامي")');
  for (const c of ['pigeon', 'bottle', 'ship', 'mail', 'camel', 'train', 'plane']) { await A.click(`[data-c=${c}]`); assert((await A.textContent('#summary strong')).length > 2); if (c === 'mail') { await A.waitForTimeout(300); await shot(A, 'write'); } }
  await A.click('[data-c=bottle]'); await A.fill('#body', 'قنينة بطيئة'); await A.click('#send'); await A.waitForSelector('#v-transit:not([hidden])');
  await A.click('#nav a[href="#write"]'); await A.click('[data-c=custom]'); await A.fill('#o-name', 'تنين'); await A.click('#o-path [data-p=air]'); await A.fill('#o-speed', '900000'); await A.fill('#body', 'مرحبا سامي،\nاشتقنالك! <script>1</script>'); await A.waitForTimeout(200); await A.click('#send');
  await A.waitForFunction(() => document.querySelectorAll('#transit .letter').length === 2);
  // The recipient sees it coming but the server withholds the text.
  const raw = await B.evaluate(async () => (await fetch('/rest/v1/rpc/my_state', { method: 'POST', body: JSON.stringify({ p_token: JSON.parse(localStorage['mersal.token']) }) })).json());
  assert.equal(raw.letters.length, 2); assert(raw.letters.every(l => l.body === null)); assert.equal(raw.letters.find(l => l.fuzzy).arrives_at, null);
  const early = await B.evaluate(async id => (await fetch('/rest/v1/rpc/open_letter', { method: 'POST', body: JSON.stringify({ p_token: JSON.parse(localStorage['mersal.token']), p_id: id }) })).json(), raw.letters.find(l => l.fuzzy).id);
  assert.deepEqual(early, { error: 'not_yet' });
  await B.reload(); await B.waitForSelector('#nav:not([hidden])'); await B.click('#nav a[href="#transit"]'); await B.waitForSelector('#transit .letter'); await B.waitForTimeout(300); await shot(B, 'transit-m'); await shot(A, 'transit');
  await B.click('#nav a[href="#inbox"]');
  // A pigeon too, on this week's paper. Then travel: sending from a new place asks again first.
  await A.click('#nav a[href="#write"]'); await A.click('[data-c=pigeon]'); await A.fill('#body', 'حمامة'); assert(await A.isDisabled('[data-paper="1"]'));
  await A.evaluate(() => { const g = navigator.geolocation, f = g.getCurrentPosition.bind(g); g.getCurrentPosition = (y, n, o) => f(y, n, { ...o, maximumAge: 0 }); }); await A.context().setGeolocation({ latitude: 33.89, longitude: 35.5 }); await A.click('#send'); await A.waitForFunction(() => document.querySelector('#w-err').textContent.includes('بيروت'));
  await A.click('#send'); await A.waitForSelector('#v-transit:not([hidden])');
  // Skip the flights: land everything but the bottle in the test database.
  require('child_process').execFileSync('psql', ['-qc', "update app.letters set arrives_at = now() where not fuzzy and arrives_at > now()"]);
  await B.reload(); await B.waitForSelector('#inbox .new-mail'); await B.click('#inbox .new-mail:has-text("حمام")'); await B.waitForSelector('.gifts .stamp.new'); assert(await B.locator('.gifts .stamp').count() >= 4); await B.waitForTimeout(200); await shot(B, 'gift-m');
  await B.click('#nav a[href="#album"]'); await B.waitForSelector('#album .rank'); assert((await B.textContent('#album .rank strong')).startsWith('2,')); await B.waitForTimeout(300); await shot(B, 'album-m'); await B.evaluate(() => document.querySelector('#panel').scrollTop = 700); await shot(B, 'album2-m'); await B.click('#nav a[href="#inbox"]');
  await B.click('#inbox .new-mail'); await B.waitForFunction(() => document.querySelectorAll('.page').length === 2);
  assert((await B.locator('.page').allTextContents()).join().includes('<script>1</script>')); await shot(B, 'inbox-m');
  await B.click('[data-reply]'); await B.waitForSelector('#v-write:not([hidden])'); await B.waitForTimeout(300); await shot(B, 'write-m');
  assert(await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // A letter on the way has no recall button. Then letter to self, settings, logout, login.
  await A.reload(); await A.waitForSelector('#nav:not([hidden])'); await A.click('#nav a[href="#transit"]'); await A.waitForSelector('#transit .letter'); assert.equal(await A.locator('#transit .foot button').count(), 0); const onWay = await A.locator('#transit .letter').count();
  await A.click('#nav a[href="#write"]'); await A.click('[data-to=self]'); await A.fill('#sp', 'tokyo'); await A.click('#self-place .sug button'); await A.click('[data-c=plane]'); await A.fill('#body', 'لنفسي'); await A.click('#send'); await A.waitForFunction(n => document.querySelectorAll('#transit .letter').length === n, onWay + 1);
  await A.click('#nav a[href="#album"]'); await A.waitForSelector('#album .rank'); await A.waitForTimeout(300); await shot(A, 'album');
  await A.click('#nav a[href="#me"]'); await shot(A, 'me'); await A.click('#logout'); await A.waitForSelector('#v-auth:not([hidden])');
  await A.click('[data-auth=login]'); await A.fill('#a-handle', 'laila_' + tag); await A.fill('#a-pass', 'wrong-pass'); await A.click('#a-go'); await A.waitForFunction(() => document.querySelector('#a-err').textContent);
  await A.click('#a-reset'); await A.fill('#a-code', codes['laila_' + tag].toLowerCase()); await A.fill('#a-pass', 'brand-new-pass'); await shot(A, 'reset'); await A.click('#a-go'); await A.waitForSelector('#code[open]'); assert.notEqual(await A.textContent('#code-v'), codes['laila_' + tag]); await A.click('#code-ok'); await A.waitForSelector('#v-write:not([hidden])'); await A.click('#nav a[href="#me"]'); await A.click('#logout'); await A.waitForSelector('#v-auth:not([hidden])');
  await A.click('[data-auth=login]'); await A.fill('#a-handle', 'laila_' + tag); await A.fill('#a-pass', 'brand-new-pass'); await A.click('#a-go'); await A.waitForSelector('#v-write:not([hidden])');
  // Without location there is no account, and an invitation link fills in the friend.
  const C = await open({ width: 390, height: 844 }, { permissions: [] }); await C.goto(base + '/?add=laila_' + tag); await C.fill('#a-name', 'x'); await C.fill('#a-handle', 'c_' + tag); await C.fill('#a-pass', 'correct-horse'); await C.click('#a-gps'); await C.waitForFunction(() => document.querySelector('#a-err').textContent); await C.click('#a-go'); assert(await C.isVisible('#v-auth')); assert.equal(await C.evaluate(() => localStorage['mersal.add']), JSON.stringify('laila_' + tag));
  // Admin: hidden from everyone else, then suspend and restore the friend.
  await A.click('#nav a[href="#me"]'); await A.waitForTimeout(500); assert(await A.isHidden('#to-admin'));
  await A.evaluate(() => { location.hash = 'admin'; }); await A.waitForFunction(() => document.querySelector('#ad-err').textContent); assert.equal(await A.locator('#ad-list .person').count(), 0);
  require('child_process').execFileSync('psql', ['-qc', `update app.users set admin = true where handle = 'laila_${tag}'`]);
  await A.click('#nav a[href="#me"]'); await A.click('#to-admin a'); await A.fill('#ad-q', 'sami_' + tag); await A.click('#ad-form button'); await A.waitForFunction(() => document.querySelectorAll('#ad-list .person').length === 1);
  await A.click('[data-ban]'); await A.click('[data-ban]'); await A.waitForSelector('#ad-list .off'); await A.waitForTimeout(300); await shot(A, 'admin');
  assert.deepEqual(errs, []); await B.reload(); await B.waitForSelector('#v-auth:not([hidden])'); assert.match(errs.splice(0).join(), /^[^,]*400[^,]*$/); // the one refused session
  await B.click('[data-auth=login]'); await B.fill('#a-handle', 'sami_' + tag); await B.fill('#a-pass', 'correct-horse'); await B.click('#a-go'); await B.waitForFunction(() => document.querySelector('#a-err').textContent.includes('موقوف'));
  await A.click('[data-ban]'); await A.click('[data-ban]'); await A.waitForFunction(() => !document.querySelector('#ad-list .off'));
  await A.click('[data-code]'); await A.click('[data-code]'); await A.waitForSelector('#code[open]'); const given = await A.textContent('#code-v'); await A.click('#code-ok');
  await B.click('#a-reset'); await B.fill('#a-code', given); await B.fill('#a-pass', 'sami-new-pass'); await B.click('#a-go'); await B.waitForSelector('#code[open]'); await B.click('#code-ok'); await B.waitForSelector('#v-write:not([hidden])');
  await A.click('#nav a[href="#write"]');
  // Google: a cancelled try, a new account, coming back, then linking it to a password account.
  const D = await open({ width: 390, height: 844 }), gid = require('crypto').randomUUID(), as = id => D.context().addCookies([{ name: 'google', value: id, url: base }]), G = '#a-google .google';
  await D.click(G); await D.waitForSelector(G); assert.equal(await D.textContent('#a-err'), ''); assert(!D.url().includes('error')); await shot(D, 'google');
  await as(gid); await D.click(G); await D.waitForSelector('#a-google-new:not([hidden])'); assert(!D.url().includes('code')); assert.equal(await D.inputValue('#a-name'), 'نور Google'); assert(await D.isHidden('#a-pass')); await shot(D, 'google-new');
  await D.fill('#a-handle', 'noor_' + tag); await D.context().setGeolocation({ latitude: 52.52, longitude: 13.4 }); await D.click('#a-gps'); await D.waitForFunction(() => document.querySelector('#a-where').textContent.startsWith('إنت')); await D.click('#a-go'); await D.waitForSelector('#v-write:not([hidden])');
  await D.click('#nav a[href="#me"]'); await D.waitForSelector('#m-google-on:not([hidden])'); assert(await D.isHidden('#codebox')); await D.click('#logout'); await D.waitForSelector(G); await D.click(G); await D.waitForSelector('#v-write:not([hidden])');
  await D.click('#nav a[href="#me"]'); await D.waitForSelector('#m-google-on:not([hidden])'); await D.click('#v-me details:last-child summary'); await D.fill('#d-pass', 'noor_' + tag); await D.click('#delform .danger'); await D.waitForSelector(G);
  await A.context().addCookies([{ name: 'google', value: gid, url: base }]); await A.click('#nav a[href="#me"]'); await A.click('#m-google .google'); await A.waitForSelector('#m-google-on:not([hidden])'); await shot(A, 'linked');
  await D.click(G); await D.waitForSelector('#v-write:not([hidden])'); assert((await D.textContent('#who')).includes('ليلى'));
  await A.click('#nav a[href="#write"]'); await A.emulateMedia({ colorScheme: 'dark' }); await A.waitForTimeout(400); await shot(A, 'dark');
  assert.deepEqual(errs, []); console.log('e2e ok'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
