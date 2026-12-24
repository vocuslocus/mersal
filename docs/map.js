// The flat map: land is one cached path, routes are redrawn on change, markers are HTML.
window.AtlasMap = function (box, topo) {
  const W = 1000, proj = d3.geoMercator().scale(W / (2 * Math.PI)).translate([W / 2, W / 2]);
  const top = proj([0, 80])[1], bottom = proj([0, -58])[1];
  const land = new Path2D(d3.geoPath(proj)(topojson.feature(topo, topo.objects.land)));
  const grat = new Path2D(d3.geoPath(proj)(d3.geoGraticule().step([20, 20])()));
  const [c1, c2] = box.querySelectorAll('canvas'), marks = box.querySelector('#marks');
  let w = 0, h = 0, dpr = 1, T = d3.zoomIdentity, routes = [], movers = [], pins = [], fitted = null, onpick = null, touched = false;
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const px = ll => { const p = proj([+ll[0], Math.max(-80, Math.min(80, +ll[1]))]); return [T.applyX(p[0]), T.applyY(p[1])]; };
  const zoom = d3.zoom().on('zoom', e => { T = e.transform; if (e.sourceEvent) touched = true; ask(); });
  const sel = d3.select(box).call(zoom).on('dblclick.zoom', null);
  let asked = 0; const ask = () => { asked = asked || requestAnimationFrame(() => { asked = 0; draw(); }); };

  function draw() {
    if (!w) return;
    const a = c1.getContext('2d'), k = T.k;
    a.setTransform(dpr, 0, 0, dpr, 0, 0); a.clearRect(0, 0, w, h);
    a.setTransform(dpr * k, 0, 0, dpr * k, dpr * T.x, dpr * T.y);
    a.strokeStyle = css('--grat'); a.lineWidth = 1 / k; a.stroke(grat);
    a.save(); a.translate(0, 3 / k); a.fillStyle = css('--edge'); a.fill(land); a.restore();
    a.fillStyle = css('--land'); a.fill(land);
    const b = c2.getContext('2d'), gp = d3.geoPath(proj, b), red = css('--red');
    b.setTransform(dpr, 0, 0, dpr, 0, 0); b.clearRect(0, 0, w, h);
    b.setTransform(dpr * k, 0, 0, dpr * k, dpr * T.x, dpr * T.y); b.lineJoin = b.lineCap = 'round';
    for (const r of routes) for (const l of r.legs) if (l.p.length > 1) {
      const line = { type: 'LineString', coordinates: l.p }, z = r.faint ? .6 : 1;
      b.setLineDash([]); b.strokeStyle = '#fff'; b.lineWidth = 7 * z / k; b.beginPath(); gp(line); b.stroke();
      b.strokeStyle = red; b.lineWidth = 3.4 * z / k; b.setLineDash(l.k === 'sea' ? [9 / k, 7 / k] : l.k === 'air' ? [1 / k, 8 / k] : []);
      b.beginPath(); gp(line); b.stroke();
    }
    place();
  }
  const place = () => { for (const m of [...pins, ...movers]) { const [x, y] = px(m.at); m.el.style.transform = `translate(${x}px,${y}px)`; } };
  function size() {
    const r = box.getBoundingClientRect(); if (!r.width || !r.height) return;
    w = r.width; h = r.height; dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [c1, c2]) { c.width = w * dpr; c.height = h * dpr; }
    const min = Math.max(w / W, h / (bottom - top));
    zoom.scaleExtent([min, 90]).extent([[0, 0], [w, h]]).translateExtent([[0, top], [W, bottom]]);
    fitted && !touched ? fit(fitted, true) : sel.call(zoom.scaleTo, Math.max(min, T.k)); draw();
  }
  function fit(pts, now) {
    fitted = pts; touched = false; if (!w || !pts.length) return;
    const q = pts.map(p => proj([+p[0], +p[1]])), xs = q.map(p => p[0]), ys = q.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = Math.min(70, Math.min(w, h) * .2);
    const k = Math.max(zoom.scaleExtent()[0], Math.min(30, (w - 2 * pad) / (x1 - x0 || .01), (h - 2 * pad) / (y1 - y0 || .01)));
    const t = zoom.constrain()(d3.zoomIdentity.translate(w / 2 - k * (x0 + x1) / 2, h / 2 - k * (y0 + y1) / 2).scale(k), [[0, 0], [w, h]], zoom.translateExtent());
    const calm = now || matchMedia('(prefers-reduced-motion:reduce)').matches;
    calm ? sel.call(zoom.transform, t) : sel.transition().duration(700).call(zoom.transform, t);
  }
  const ro = new ResizeObserver(size); ro.observe(box); size();
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', ask);
  box.addEventListener('click', e => {
    if (!onpick || e.target.closest('button') || e.defaultPrevented) return;
    const r = box.getBoundingClientRect(), ll = proj.invert([T.invertX(e.clientX - r.left), T.invertY(e.clientY - r.top)]);
    if (Math.abs(ll[1]) < 80 && Math.abs(ll[0]) <= 180) onpick(ll);
  });
  document.getElementById('zin').onclick = () => sel.transition().duration(200).call(zoom.scaleBy, 1.8);
  document.getElementById('zout').onclick = () => sel.transition().duration(200).call(zoom.scaleBy, 1 / 1.8);
  document.getElementById('zfit').onclick = () => fitted && fit(fitted);
  const make = (cls, html) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; marks.append(el); return el; };
  return {
    fit,
    // routes: [{legs, faint}], pins: [{at, label}]
    show(rs, ps) {
      routes = rs; marks.replaceChildren(); movers = [];
      pins = ps.map((p, i) => { const el = make('pin' + (i % 2 && ps.length === 2 && +ps[1].at[1] > +ps[0].at[1] || !(i % 2) && ps.length === 2 && +ps[0].at[1] >= +ps[1].at[1] ? ' up' : ''), '<i></i><span></span>'); el.lastChild.textContent = p.label; if (!p.label) el.lastChild.remove(); return { at: p.at, el }; });
      ask();
    },
    mover(small) { const m = { at: [0, 0], el: make('mover' + (small ? ' small' : ''), ''), art: '' }; movers.push(m);
      return (at, art) => { m.at = at; if (m.art !== art) m.el.innerHTML = Art.svg(m.art = art); const [x, y] = px(at); m.el.style.transform = `translate(${x}px,${y}px)`; }; },
    pick(fn) { onpick = fn; box.classList.toggle('pick', !!fn); }
  };
};
