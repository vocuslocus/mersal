// Local stand-in for Supabase: serves docs/ and maps /rest/v1/rpc/* onto a local Postgres.
// PGHOST=… PGPORT=… PGUSER=… PGDATABASE=… node test/dev-server.js 8123
const http = require('http'), fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const root = path.join(__dirname, '../docs'), T = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/json' };
const lit = v => v === null ? 'null' : typeof v === 'number' ? String(v) : "'" + (typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''") + "'";
// Stand-in for Google through Supabase Auth: the "google" cookie holds who is signed in at Google.
const crypto = require('crypto'), codes = new Map(), body = q => new Promise(r => { let b = ''; q.on('data', d => b += d).on('end', () => r(b)); });
async function auth(q, s, u) {
  const json = (c, o) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (u.pathname.endsWith('/settings')) return json(200, { external: { google: true } });
  if (u.pathname.endsWith('/authorize')) {
    const sub = /google=([\w-]+)/.exec(q.headers.cookie || '')?.[1], to = new URL(u.searchParams.get('redirect_to')), code = crypto.randomUUID();
    if (sub) { codes.set(code, { sub, c: u.searchParams.get('code_challenge') }); to.searchParams.set('code', code); } else to.searchParams.set('error', 'access_denied');
    s.writeHead(302, { Location: to.href }); return s.end();
  }
  const b = JSON.parse(await body(q)), k = codes.get(b.auth_code); codes.delete(b.auth_code);
  if (!k || crypto.createHash('sha256').update(b.code_verifier).digest('base64url') !== k.c) return json(400, {});
  json(200, { access_token: Buffer.from(JSON.stringify({ sub: k.sub, app_metadata: { providers: ['google'] }, user_metadata: { full_name: 'نور Google' } })).toString('base64url') });
}
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), m = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (u.pathname.startsWith('/auth/v1/')) return auth(q, s, u);
  if (m) {
    const jwt = q.headers.authorization?.slice(7), who = jwt ? `set role authenticated; set request.jwt.claims = ${lit(Buffer.from(jwt, 'base64url').toString())};` : 'set role anon;';
    let b = ''; q.on('data', d => b += d).on('end', () => {
      const args = Object.entries(JSON.parse(b)).filter(([k]) => /^\w+$/.test(k)).map(([k, v]) => `${k}=>${lit(v)}`).join(',');
      const p = execFile('psql', ['-qAtX', '-v', 'ON_ERROR_STOP=1'], (e, out, err) => { s.setHeader('Content-Type', 'application/json'); if (e) { s.statusCode = 400; const t = err.match(/ERROR:\s+(.*)/)?.[1]; if (t !== 'auth') console.error(m[1], err); s.end(JSON.stringify({ message: t })); } else s.end(out.trim()); });
      p.stdin.end(`${who} select public.${m[1]}(${args});`);
    }); return;
  }
  if (u.pathname === '/config.js') { s.setHeader('Content-Type', T.js); return s.end("window.MERSAL={url:'',key:'dev',mapbox:" + JSON.stringify(process.env.MAPBOX || '') + '}'); }
  const f = path.join(root, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
  fs.readFile(f, (e, d) => { if (e) { s.statusCode = 404; return s.end(); } s.setHeader('Content-Type', T[f.split('.').pop()] || 'application/octet-stream'); s.end(d); });
}).listen(+process.argv[2] || 8123);
