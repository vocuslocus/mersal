// Mapbox version of the map, with the same methods as AtlasMap (map.js).
// Resolves to null when Mapbox cannot run (no token, no WebGL, offline), so the caller falls back.
window.MapboxMap = async function (box, token) {
  if (!token || !window.mapboxgl || !mapboxgl.supported()) return null;
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const gl = document.createElement('div'); gl.id = 'gl'; box.prepend(gl);
  const marks = box.querySelector('#marks');
  let data = { type: 'FeatureCollection', features: [] }, movers = [], pins = [], fitted = null, touched = false, onpick = null;

  const name = ['coalesce', ['get', 'name_ar'], ['get', 'name']], view = ['match', ['get', 'worldview'], ['all', 'US'], true, false];
  function style() {
    const land = css('--land'), sea = css('--sea'), edge = css('--edge'), ink = '#15282e', halo = css('--land'), red = css('--red');
    const src = { source: 'streets' }, wide = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], 6, a, 16, b];
    const route = (id, dash, k, w = 3.4) => ({ id, type: 'line', source: 'route', ...(k && { filter: ['==', ['get', 'k'], k] }), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': k ? red : '#fff', 'line-width': ['*', w, ['get', 'z']], ...(dash && { 'line-dasharray': dash }) } });
    const label = (id, layer, filter, size, minzoom, more = {}) => ({ id, type: 'symbol', ...src, 'source-layer': layer, minzoom, filter: ['all', view, filter], layout: { 'text-field': name, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-size': size, 'text-max-width': 8, ...more }, paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.4 } });
    return {
      version: 8, projection: { name: 'mercator' }, glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
      sources: { streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' }, route: { type: 'geojson', data } },
      layers: [
        { id: 'ground', type: 'background', paint: { 'background-color': land } },
        { id: 'water', type: 'fill', ...src, 'source-layer': 'water', paint: { 'fill-color': sea } },
        { id: 'shore', type: 'line', ...src, 'source-layer': 'water', paint: { 'line-color': edge, 'line-width': 1.5 } },
        { id: 'rivers', type: 'line', ...src, 'source-layer': 'waterway', minzoom: 7, paint: { 'line-color': sea, 'line-width': wide(.6, 5) } },
        { id: 'streets', type: 'line', ...src, 'source-layer': 'road', minzoom: 11, filter: ['match', ['get', 'class'], ['street', 'tertiary', 'secondary'], true, false], paint: { 'line-color': '#fff', 'line-opacity': .55, 'line-width': wide(.3, 8) } },
        { id: 'roads', type: 'line', ...src, 'source-layer': 'road', minzoom: 6, filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false], paint: { 'line-color': '#fff', 'line-opacity': .75, 'line-width': wide(.7, 14) } },
        { id: 'borders', type: 'line', ...src, 'source-layer': 'admin', filter: ['all', view, ['==', ['get', 'admin_level'], 0], ['==', ['get', 'maritime'], 'false']], paint: { 'line-color': edge, 'line-width': 1.4, 'line-dasharray': [3, 2] } },
        label('towns', 'place_label', ['==', ['get', 'class'], 'settlement'], ['interpolate', ['linear'], ['zoom'], 4, 12, 12, 18], 4, { 'symbol-sort-key': ['get', 'symbolrank'] }),
        label('quarters', 'place_label', ['==', ['get', 'class'], 'settlement_subdivision'], 13, 11),
        label('countries', 'place_label', ['==', ['get', 'class'], 'country'], ['interpolate', ['linear'], ['zoom'], 2, 12, 6, 18], 2),
        route('case', null, null, 7), route('land', null, 'land'), route('sea', [2.4, 2], 'sea'), route('air', [.1, 2.3], 'air')
      ]
    };
  }

  mapboxgl.accessToken = token;
  if (mapboxgl.getRTLTextPluginStatus() === 'unavailable') mapboxgl.setRTLTextPlugin(new URL('vendor/mapbox-gl-rtl-text.js', location.href).href, null, true);
  let map;
  try { map = new mapboxgl.Map({ container: gl, style: style(), center: [30, 34], zoom: 2.5, minZoom: .6, maxZoom: 17, attributionControl: false, logoPosition: 'top-right', dragRotate: false, pitchWithRotate: false, touchPitch: false, doubleClickZoom: true }); }
  catch { gl.remove(); return null; }
  map.touchZoomRotate.disableRotation();
  map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
  const ok = await new Promise(done => {
    const t = setTimeout(() => done(false), 12000), end = v => { clearTimeout(t); done(v); };
    map.once('load', () => end(true));
    // Before the first load, a refused token or an unreachable tile source means no map at all.
    map.on('error', e => { if ([401, 403, 429].includes(e.error?.status) || e.sourceId === 'streets' || /token/i.test(e.error?.message) || !navigator.onLine) end(false); });
  });
  if (!ok) { map.remove(); gl.remove(); return null; }
  box.classList.add('mapbox');

  // Longitudes run past ±180 so that a Pacific crossing is one continuous line.
  const unwrap = p => { let last = null; return p.map(q => { let x = q[0]; if (last !== null) x += 360 * Math.round((last - x) / 360); last = x; return [x, q[1]]; }); };
  const arc = p => { const out = [p[0]]; for (let i = 1; i < p.length; i++) { const n = Math.max(1, Math.ceil(Route.dist(p[i - 1], p[i]) / 150)); for (let s = 1; s <= n; s++) out.push(Route.locate([{ k: 'air', h: 1, p: [p[i - 1], p[i]] }], s / n).at); } return out; };
  const place = () => {
    const c = map.getCenter().lng;
    for (const m of [...pins, ...movers]) { const q = map.project([+m.at[0] + 360 * Math.round((c - m.at[0]) / 360), +m.at[1]]); m.el.style.transform = `translate(${q.x}px,${q.y}px)`; }
  };
  map.on('move', e => { if (e.originalEvent) touched = true; place(); });
  map.on('click', e => { if (onpick) { const q = e.lngLat.wrap(); if (Math.abs(q.lat) < 80) onpick([q.lng, q.lat]); } });
  const fit = (pts, now) => {
    fitted = pts; touched = false; if (!pts.length) return;
    const u = unwrap(pts.map(p => [+p[0], +p[1]])), xs = u.map(p => p[0]), ys = u.map(p => Math.max(-80, Math.min(80, p[1])));
    const r = box.getBoundingClientRect(); if (!r.width || !r.height) return;
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: Math.min(70, Math.min(r.width, r.height) * .2), maxZoom: 9, duration: now || matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 700 });
  };
  const ro = new ResizeObserver(() => { const r = box.getBoundingClientRect(); if (!r.width || !r.height) return; map.resize(); if (fitted && !touched) fit(fitted, true); place(); }); ro.observe(box);
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => map.setStyle(style()));
  document.getElementById('zin').onclick = () => map.zoomIn();
  document.getElementById('zout').onclick = () => map.zoomOut();
  document.getElementById('zfit').onclick = () => fitted && fit(fitted);
  const make = (cls, html) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; marks.append(el); return el; };
  return {
    fit, kind: 'mapbox',
    show(rs, ps) {
      data = { type: 'FeatureCollection', features: rs.flatMap(r => r.legs.filter(l => l.p.length > 1).map(l => ({ type: 'Feature', properties: { k: l.k, z: r.faint ? .6 : 1 }, geometry: { type: 'LineString', coordinates: unwrap(l.k === 'air' ? arc(l.p) : l.p) } }))) };
      map.getSource('route')?.setData(data);
      marks.replaceChildren(); movers = [];
      const high = ps.length === 2 && +ps[1].at[1] > +ps[0].at[1] ? 1 : 0;
      pins = ps.map((p, i) => { const el = make('pin' + (ps.length === 2 && i === high ? ' up' : ''), '<i></i><span></span>'); if (p.label) el.lastChild.textContent = p.label; else el.lastChild.remove(); return { at: p.at, el }; });
      place();
    },
    mover(small) {
      const m = { at: [0, 0], el: make('mover' + (small ? ' small' : ''), ''), art: '' }; movers.push(m);
      return (at, art) => { m.at = at; if (m.art !== art) m.el.innerHTML = Art.svg(m.art = art); place(); };
    },
    pick(fn) { onpick = fn; box.classList.toggle('pick', !!fn); }
  };
};
