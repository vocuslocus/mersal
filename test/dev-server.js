// Local stand-in for Supabase: serves docs/ and maps /rest/v1/rpc/* onto a local Postgres.
// PGHOST=… PGPORT=… PGUSER=… PGDATABASE=… node test/dev-server.js 8123
const http = require('http'), fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const root = path.join(__dirname, '../docs'), T = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/json' };
const lit = v => v === null ? 'null' : typeof v === 'number' ? String(v) : "'" + (typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''") + "'";
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), m = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (m) {
    let b = ''; q.on('data', d => b += d).on('end', () => {
      const args = Object.entries(JSON.parse(b)).filter(([k]) => /^\w+$/.test(k)).map(([k, v]) => `${k}=>${lit(v)}`).join(',');
      const p = execFile('psql', ['-qAtX', '-v', 'ON_ERROR_STOP=1'], (e, out, err) => { s.setHeader('Content-Type', 'application/json'); if (e) { s.statusCode = 400; const t = err.match(/ERROR:\s+(.*)/)?.[1]; if (t !== 'auth') console.error(m[1], err); s.end(JSON.stringify({ message: t })); } else s.end(out.trim()); });
      p.stdin.end(`set role anon; select public.${m[1]}(${args});`);
    }); return;
  }
  if (u.pathname === '/config.js') { s.setHeader('Content-Type', T.js); return s.end("window.MERSAL={url:'',key:'dev',mapbox:" + JSON.stringify(process.env.MAPBOX || '') + '}'); }
  const f = path.join(root, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
  fs.readFile(f, (e, d) => { if (e) { s.statusCode = 404; return s.end(); } s.setHeader('Content-Type', T[f.split('.').pop()] || 'application/octet-stream'); s.end(d); });
}).listen(+process.argv[2] || 8123);
