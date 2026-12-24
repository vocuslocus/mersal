// Routing: turns two places and a courier into timed legs over land, sea and air.
// Used by the page and by test/route.test.js.
(function (root) {
  const R = 6371, rad = Math.PI / 180;
  const dist = (a, b) => {
    const x = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
      Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  const len = p => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; };

  // hours = time spent moving per day; wait = fixed handling hours
  const COURIERS = {
    pigeon: { name: 'حمام زاجل', path: 'air', speed: 70, day: 10, note: '70 كم/س، يطير 10 ساعات باليوم' },
    bottle: { name: 'قنينة بالبحر', path: 'sea', speed: 1.5, fuzzy: true, note: 'على هوى الموج، حوالي 1.5 كم/س' },
    ship: { name: 'سفينة', path: 'sea', speed: 35, wait: 12, note: '35 كم/س، ونص يوم بالمرفأ' },
    mail: { name: 'بريد عادي', path: 'mix', note: 'شاحنة وباخرة وطيارة، مع فرز' },
    camel: { name: 'قافلة جمال', path: 'land', speed: 5, day: 10, note: '5 كم/س، تمشي 10 ساعات باليوم' },
    train: { name: 'قطار', path: 'land', speed: 90, note: '90 كم/س ليل نهار' },
    plane: { name: 'طيارة', path: 'air', speed: 850, wait: 2, note: '850 كم/س، وساعتين تحضير' },
    custom: { name: 'بساط الريح', path: 'air', speed: 300, note: 'إنت بتختار الاسم والطريق والسرعة' }
  };
  const TRUCK = 70, SHIP = 35, PLANE = 800;

  function Router(geo) {
    const W = 360, N = W * 180;
    const bin = atob(geo.sea), sea = new Uint8Array(N);
    for (let i = 0; i < N; i++) sea[i] = bin.charCodeAt(i >> 3) >> (i & 7) & 1;
    const canal = new Set(geo.canals), memo = new Map();
    const cell = p => Math.min(179, Math.max(0, Math.floor(90 - p[1]))) * W + ((Math.floor(p[0] + 180) % W) + W) % W;
    const mid = i => [i % W - 179.5, 89.5 - (i / W | 0)];
    // The Siberian and Canadian Arctic is frozen: no boats there.
    const ice = i => { const m = mid(i); return m[1] > 66 && (m[0] > 55 || m[0] < -70); };
    const sail = (i, canals) => sea[i] && !ice(i) && (canals || !canal.has(i));
    const nearestSea = (p, canals) => {
      let best = -1, d = Infinity;
      for (let i = 0; i < N; i++) if (sail(i, canals)) {
        const m = mid(i); if (Math.abs(m[1] - p[1]) * 111 > d) continue;
        const e = dist(p, m); if (e < d) { d = e; best = i; }
      }
      return best;
    };

    // Dijkstra on the 1° grid. cost(cell) multiplies distance; Infinity blocks it.
    function search(a, b, cost) {
      const g = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), heap = [[0, a]];
      const push = x => { let i = heap.push(x) - 1; while (i) { const p = i - 1 >> 1; if (heap[p][0] <= x[0]) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
      const pop = () => {
        const top = heap[0], x = heap.pop(), n = heap.length;
        if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= x[0]) break; heap[i] = heap[c]; i = c; } heap[i] = x; }
        return top;
      };
      g[a] = 0;
      while (heap.length) {
        const [d, i] = pop(); if (i === b) break; if (d > g[i]) continue;
        const r = i / W | 0, c = i % W, m = mid(i);
        for (let dr = -1; dr < 2; dr++) for (let dc = -1; dc < 2; dc++) {
          if (!dr && !dc || r + dr < 0 || r + dr > 179) continue;
          const j = (r + dr) * W + (c + dc + W) % W, k = cost(j); if (k === Infinity) continue;
          const e = d + dist(m, mid(j)) * k;
          if (e < g[j]) { g[j] = e; prev[j] = i; push([e, j]); }
        }
      }
      if (g[b] === Infinity) return null;
      const out = []; for (let i = b; i >= 0; i = prev[i]) out.push(i);
      return out.reverse();
    }
    const near = d => ((d + 540) % 360) - 180;
    // Straighten the staircase wherever a direct line stays on the same kind of cell.
    function smooth(cells, same) {
      const out = [mid(cells[0])];
      for (let i = 0; i < cells.length - 1;) {
        let j = Math.min(cells.length - 1, i + 60);
        for (; j > i + 1; j--) {
          const a = mid(cells[i]), b = mid(cells[j]), dx = near(b[0] - a[0]), dy = b[1] - a[1];
          const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 4); let ok = true;
          for (let s = 1; s < n && ok; s++) ok = same(cell([near(a[0] + dx * s / n), a[1] + dy * s / n]), cells[i]);
          if (ok) break;
        }
        const a = out[out.length - 1], b = mid(cells[j]), dx = near(b[0] - a[0]), dy = b[1] - a[1];
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 4));
        for (let s = 1; s <= n; s++) out.push([near(a[0] + dx * s / n), a[1] + dy * s / n]);
        i = j;
      }
      return out;
    }
    const round = p => p.map(q => [+q[0].toFixed(2), +q[1].toFixed(2)]);
    const leg = (k, p, speed, day) => { const km = len(p); return { k, p: round(p), km: Math.round(km), h: km / speed * 24 / (day || 24) }; };
    const wait = (at, h) => ({ k: 'wait', p: round([at]), km: 0, h });

    function seaPath(a, b, canals) {
      const ca = nearestSea(a, canals), cb = nearestSea(b, canals), key = 's' + ca + '_' + cb + canals;
      if (!memo.has(key)) {
        const c = search(ca, cb, j => sail(j, canals) ? 1 : Infinity);
        memo.set(key, c && smooth(c, j => sea[j]));
      }
      const p = memo.get(key); if (!p) return null;
      if (p.length > 1) return p;
      // Both ends share one stretch of water: go out and come back.
      return [p[0], [p[0][0] + .2, p[0][1] + .1], p[0]];
    }
    function landLegs(a, b, speed, day) {
      const direct = dist(a, b), ca = cell(a), cb = cell(b);
      if (direct < 160) return [leg('land', [a, b], speed, day)];
      const key = 'l' + ca + '_' + cb;
      if (!memo.has(key)) memo.set(key, search(ca, cb, j => sea[j] ? 4 : 1));
      const cells = memo.get(key), runs = [];
      for (const c of cells) { const k = sea[c] ? 'sea' : 'land', l = runs[runs.length - 1]; l && l.k === k ? l.c.push(c) : runs.push({ k, c: [c] }); }
      // Water one cell wide is a coastline on this coarse grid, not a crossing.
      const flat = [];
      for (const r of runs) { const k = r.k === 'sea' && r.c.length < 3 ? 'land' : r.k, l = flat[flat.length - 1]; l && l.k === k ? l.c.push(...r.c) : flat.push({ k, c: [...r.c] }); }
      let at = a;
      return flat.map((r, i) => {
        const p = smooth(r.c, (j, s) => sea[j] === sea[s]);
        if (i === 0) p[0] = a; else p.unshift(at);
        if (i === flat.length - 1) { if (p.length > 1 && !(i === 0 && p.length === 1)) p[p.length - 1] = b; else p.push(b); }
        at = p[p.length - 1];
        return leg(r.k, p, speed, day);
      });
    }
    function seaLegs(a, b, speed, shore, canals) {
      const p = seaPath(a, b, canals); if (!p) return null;
      return [leg('land', [a, p[0]], shore), leg('sea', p, speed), leg('land', [p[p.length - 1], b], shore)];
    }
    const hub = p => { const c = geo.cities.find(c => dist(p, [c[4], c[3]]) < 250); return c ? [c[4], c[3]] : p; };

    function mail(a, b, path) {
      const h1 = hub(a), h2 = hub(b), far = dist(h1, h2) > 300;
      if (path === 'land' || !far) return [wait(a, 12), ...landLegs(a, b, TRUCK), wait(b, 12)];
      if (path === 'sea') { const s = seaLegs(a, b, SHIP, TRUCK, true); return s && [wait(a, 12), s[0], wait(s[1].p[0], 12), s[1], wait(s[2].p[0], 12), s[2]]; }
      const fly = (from, n) => [leg('air', [from, h2], PLANE), wait(h2, n), leg('land', [h2, b], TRUCK)];
      if (path === 'mix') {
        // Truck to the port, ship to a big port on the way, plane from there, truck to the door.
        const s = seaPath(a, b, true), total = s && len(s);
        if (s) for (const c of geo.cities) {
          const q = [c[4], c[3]]; let run = 0, best = -1, bd = 130;
          if (dist(q, h2) < 300 || dist(q, a) < 300) continue;
          for (let i = 1; i < s.length; i++) { run += dist(s[i - 1], s[i]); const d = dist(s[i], q); if (run > total * .25 && run < total * .8 && d < bd) { bd = d; best = i; } }
          if (best < 0) continue;
          return [wait(a, 8), leg('land', [a, s[0]], TRUCK), leg('sea', s.slice(0, best + 1).concat([q]), SHIP), wait(q, 12), ...fly(q, 8)];
        }
      }
      return [wait(a, 8), leg('land', [a, h1], TRUCK), wait(h1, 8), ...fly(h1, 8)];
    }

    // opt: {path, speed} for mail and custom. Returns {legs, hours, km} or null.
    this.plan = (id, a, b, opt = {}) => {
      const c = COURIERS[id], path = opt.path || c.path, speed = id === 'custom' ? opt.speed || c.speed : c.speed;
      let legs;
      if (id === 'mail') legs = mail(a, b, path);
      else if (path === 'air') legs = [leg('air', [a, b], speed, c.day)];
      else if (path === 'land') legs = landLegs(a, b, speed, c.day);
      else legs = seaLegs(a, b, speed, id === 'custom' ? speed : 40, id !== 'bottle');
      if (!legs) return null;
      if (c.wait) legs.unshift(wait(a, c.wait));
      legs = legs.filter(l => l.h > 0);
      const hours = legs.reduce((s, l) => s + l.h, 0), min = id === 'custom' ? 1 / 60 : 1 / 6;
      if (hours < min) legs.push(wait(b, min - hours + 1e-4));
      return { legs, hours: Math.max(hours, min + 1e-4), km: legs.reduce((s, l) => s + l.km, 0) };
    };
  }

  // Where the letter is after a fraction f (0..1) of its travel time.
  function locate(legs, f) {
    const total = legs.reduce((s, l) => s + l.h, 0); let t = Math.min(1, Math.max(0, f)) * total;
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      if (t > l.h && i < legs.length - 1) { t -= l.h; continue; }
      if (l.p.length < 2) return { at: l.p[0], i, kind: l.k, done: 0 };
      let d = (l.h ? Math.min(1, t / l.h) : 1) * len(l.p);
      for (let j = 1; j < l.p.length; j++) {
        const a = l.p[j - 1], b = l.p[j], s = dist(a, b);
        if (d <= s || j === l.p.length - 1) return { at: slerp(a, b, s ? Math.min(1, d / s) : 1), i, kind: l.k, done: j };
        d -= s;
      }
    }
  }
  function slerp(a, b, f) {
    const d = dist(a, b) / R; if (d < 1e-6) return b;
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const v = p => [Math.cos(p[1] * rad) * Math.cos(p[0] * rad), Math.cos(p[1] * rad) * Math.sin(p[0] * rad), Math.sin(p[1] * rad)];
    const [x, y, z] = v(a).map((q, i) => q * A + v(b)[i] * B);
    return [Math.atan2(y, x) / rad, Math.atan2(z, Math.hypot(x, y)) / rad];
  }
  const api = { Router, COURIERS, locate, dist, len };
  if (typeof module === 'object') module.exports = api; else root.Route = api;
})(this);
