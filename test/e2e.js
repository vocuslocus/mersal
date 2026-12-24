// Two people exchange letters against test/dev-server.js.
// BASE=http://localhost:8123 node test/e2e.js [screenshot-dir]
const { chromium } = require('playwright'), assert = require('assert'), dir = process.argv[2];
(async () => {
  const b = await chromium.launch(), base = process.env.BASE || 'http://localhost:8123', tag = Date.now().toString(36), errs = [];
  const open = async (vp, o = {}) => { const c = await b.newContext({ viewport: vp, locale: 'ar', reducedMotion: 'reduce', ...o }), p = await c.newPage(); p.setDefaultTimeout(10000); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text())); await p.goto(base); return p; };
  const shot = (p, n) => dir && p.screenshot({ path: `${dir}/${n}.png` });
  const join = async (p, name, handle, city) => {
    await p.fill('#a-name', name); await p.fill('#a-handle', handle); await p.fill('#a-pass', 'correct-horse'); await p.fill('#ap', city); await p.click('#a-place .sug button'); await p.click('#a-go'); await p.waitForSelector('#v-write:not([hidden])');
  };
  const [A, B] = await Promise.all([open({ width: 1240, height: 860 }), open({ width: 390, height: 844 }, { hasTouch: true })]);
  await A.waitForSelector('#v-auth:not([hidden])'); await A.waitForTimeout(400); await shot(A, 'auth'); await shot(B, 'auth-m');
  await Promise.all([join(A, 'ليلى', 'laila_' + tag, 'دمشق'), join(B, 'سامي <b>x</b>', 'sami_' + tag, 'berlin')]);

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
  // Skip the one-minute flight: land the fast letter in the test database.
  require('child_process').execFileSync('psql', ['-qc', "update app.letters set arrives_at = now() where not fuzzy and arrives_at > now()"]);
  await B.reload(); await B.waitForSelector('#inbox .new-mail'); await B.click('#inbox .new-mail'); await B.waitForSelector('.page');
  assert((await B.textContent('.page')).includes('<script>1</script>')); await shot(B, 'inbox-m');
  await B.click('[data-reply]'); await B.waitForSelector('#v-write:not([hidden])'); await B.waitForTimeout(300); await shot(B, 'write-m');
  assert(await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // Recall while on the way, then letter to self, settings, logout, login.
  await A.reload(); await A.waitForSelector('#nav:not([hidden])'); await A.click('#nav a[href="#transit"]'); await A.click('[data-recall]'); await A.click('[data-recall]'); await A.waitForSelector('#transit .empty');
  await A.click('#nav a[href="#write"]'); await A.click('[data-to=self]'); await A.fill('#sp', 'tokyo'); await A.click('#self-place .sug button'); await A.click('[data-c=plane]'); await A.fill('#body', 'لنفسي'); await A.click('#send'); await A.waitForSelector('#transit .letter');
  await A.click('#nav a[href="#me"]'); await shot(A, 'me'); await A.click('#logout'); await A.waitForSelector('#v-auth:not([hidden])');
  await A.click('[data-auth=login]'); await A.fill('#a-handle', 'laila_' + tag); await A.fill('#a-pass', 'wrong-pass'); await A.click('#a-go'); await A.waitForFunction(() => document.querySelector('#a-err').textContent);
  await A.fill('#a-pass', 'correct-horse'); await A.click('#a-go'); await A.waitForSelector('#v-write:not([hidden])');
  await A.emulateMedia({ colorScheme: 'dark' }); await A.waitForTimeout(400); await shot(A, 'dark');
  assert.deepEqual(errs, []); console.log('e2e ok'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
