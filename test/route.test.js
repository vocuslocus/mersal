// node test/route.test.js
const assert = require('assert'), { Router, COURIERS, locate } = require('../docs/route.js');
const geo = require('../docs/geo.json'), r = new Router(geo);
const P = { damascus: [36.3, 33.5], beirut: [35.5, 33.9], newyork: [-74, 40.7], berlin: [13.4, 52.5], dubai: [55.3, 25.3], jeddah: [39.2, 21.5], tokyo: [139.7, 35.7], sydney: [151.2, -33.9], la: [-118.2, 34] };
const pairs = [['damascus', 'berlin'], ['beirut', 'newyork'], ['damascus', 'beirut'], ['dubai', 'jeddah'], ['tokyo', 'la'], ['sydney', 'berlin'], ['damascus', 'damascus']];
for (const [a, b] of pairs) for (const id in COURIERS) for (const path of id === 'mail' ? ['mix', 'land', 'sea', 'air'] : id === 'custom' ? ['land', 'sea', 'air'] : [undefined]) {
  const t = Date.now(), p = r.plan(id, P[a], P[b], { path, speed: 120 });
  assert(p, `${id} ${a}-${b}`); assert(p.hours > 0 && isFinite(p.hours) && p.hours < 90000);
  for (const l of p.legs) for (const q of l.p) assert(isFinite(q[0]) && isFinite(q[1]));
  for (let i = 1; i < p.legs.length; i++) { const x = p.legs[i - 1].p.at(-1), y = p.legs[i].p[0]; assert(Math.hypot(x[0] - y[0], x[1] - y[1]) < .02, `gap ${id} ${a}-${b} ${path}`); }
  const e = locate(p.legs, 1).at; assert(Math.hypot(e[0] - P[b][0], e[1] - P[b][1]) < .05, `end ${id} ${a}-${b} ${path} ${e}`);
  const s = locate(p.legs, 0).at; assert(Math.hypot(s[0] - P[a][0], s[1] - P[a][1]) < .05);
  console.log(a, b, id, path || '', p.km + 'km', (p.hours / 24).toFixed(1) + 'd', p.legs.map(l => l.k + (l.k === 'wait' ? '' : l.km)).join('>'), Date.now() - t + 'ms');
}
