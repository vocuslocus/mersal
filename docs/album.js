// What can be collected, and how each stamp is drawn. Rules live in db/002_rewards.sql.
window.Album = function (features) {
  const k = '#15282e', esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const byId = new Map(features.map(f => [f.id, f]));
  const COLORS = ['#a9d6e0', '#f3b3ab', '#f2cd6b', '#bfe0c4', '#c9d3f0', '#e3c2dc', '#f6dfa0', '#8ccbd8'];
  const hash = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const RANKS = [[0, 'ساعي جديد'], [1000, 'ساعي الحارة'], [5000, 'ساعي المدينة'], [15000, 'بريد القوافل'], [40075, 'لفّ الأرض'], [100000, 'ريّس البحار'], [384400, 'بريد القمر']];
  const PAPERS = ['كلاسيك', 'سماوي', 'رمال', 'زيتون', 'دفتر', 'موج', 'ليلة قمر'];
  const RARE = ['', 'نادر', 'ذهبي'];
  const MISSIONS = [['ابعت حمامة زاجلة لصديق', 'pigeon'], ['اكتب رسالة طويلة لصديق، 300 حرف أو أكتر'], ['ارمي قنينة بالبحر لصديق', 'bottle'], ['ابعت رسالة بالبريد العادي لصديق', 'mail'], ['ابعت قافلة جمال لصديق', 'camel'], ['راسل صديق ما كتبتلو من أسبوعين'], ['ابعت سفينة لصديق', 'ship'], ['ابعت رسالة بالقطار لصديق', 'train']];
  const globe = '<circle cx="32" cy="30" r="20" fill="#5fa8b8"/><path fill="#f2cd6b" d="M20 16c6-2 12 0 12 5s-8 4-8 9-9 3-11-1c0-6 3-10 7-13zM38 28c6-4 12-1 13 4-1 7-5 12-10 14-4-4 1-8-3-11z"/>';
  const letter = (x, y) => `<path fill="#fff" d="M${x} ${y}h18v12h-18z"/><path d="M${x} ${y}l9 7 9-7"/>`;
  const SPECIAL = {
    sent: ['أول رسالة', 'رسالة منك وصلت وانفتحت', '#f2cd6b', `${letter(23, 26)}<path fill="#fff" d="M23 30C12 30 8 22 6 14c8 0 15 4 17 10zM41 30c11 0 15-8 17-16-8 0-15 4-17 10z"/>`],
    got: ['صندوقي', 'فتحت أول رسالة وصلتك', '#a9d6e0', `<path d="M32 40v20"/><path fill="#c8322b" d="M12 22a9 9 0 0118 0v18H12z"/><path fill="#d8574f" d="M21 13h22a9 9 0 019 9v18H30V22a9 9 0 00-9-9z"/><path fill="#f2cd6b" d="M42 24V8h9v6h-6v10z"/><path d="M16 26h10"/>`],
    far: ['عابر القارات', 'رسالة قطعت 5,000 كم أو أكتر', '#f3b3ab', `${globe}<path stroke="#c8322b" stroke-width="3" d="M10 40C14 4 50 2 55 30"/><path fill="#c8322b" d="M50 27l5 7 5-8z"/>`],
    patient: ['الصبور', 'رسالة أخدت 30 يوم أو أكتر', '#f6dfa0', `<path fill="#fff" d="M18 10h28c0 12-10 14-10 20s10 8 10 20H18c0-12 10-14 10-20S18 22 18 10z"/><path fill="#e0a23c" d="M23 18h18c-3 6-7 7-9 12-2-5-6-6-9-12zM20 48c2-7 8-7 12-10 4 3 10 3 12 10z"/><path stroke-width="4" d="M14 9h36M14 51h36"/>`],
    reply: ['ردّ الجميل', 'إنت وصديقك كل واحد فتح رسالة من التاني', '#c9d3f0', `${letter(6, 12)}${letter(40, 38)}<path stroke="#c8322b" stroke-width="3" d="M30 18h18v14M34 45H16V32"/><path fill="#c8322b" d="M43 31h10l-5 7zM11 33h10l-5-7z"/>`],
    friends: ['لمّة', 'تبادلت رسائل مع 5 أصدقاء', '#bfe0c4', [[32, 12], [51, 26], [44, 48], [20, 48], [13, 26]].map(([x, y], i) => `<path d="M32 32L${x} ${y}"/><circle cx="${x}" cy="${y}" r="7" fill="${['#c8322b', '#f2cd6b', '#5fa8b8', '#fff', '#e0a23c'][i]}"/>`).join('') + '<circle cx="32" cy="32" r="6" fill="#2d3f63"/>'],
    fleet: ['أسطول كامل', 'استعملت الوسائل التمانية كلها', '#8ccbd8', `<path stroke-width="3" d="M16 58V8"/><path fill="#c8322b" d="M16 9c10-5 18 5 34 0v26c-16 5-24-5-34 0z"/><path fill="#f2cd6b" d="M33 13l3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z"/>`],
    earth: ['لفّة حول الأرض', 'رسائلك قطعت 40,075 كم', '#e3c2dc', `${globe}<ellipse cx="32" cy="30" rx="29" ry="9" stroke="#c8322b" stroke-width="3" transform="rotate(-18 32 30)"/>`],
    moon: ['وصلت القمر', 'رسائلك قطعت 384,400 كم', '#2d3f63', `<circle cx="34" cy="28" r="20" fill="#f4ead0"/><circle cx="27" cy="22" r="4" fill="#dccfa8"/><circle cx="42" cy="32" r="5" fill="#dccfa8"/><circle cx="32" cy="40" r="2.500" fill="#dccfa8"/>${letter(5, 42)}`]
  };
  const svg = inner => `<svg viewBox="0 0 64 64" aria-hidden="true" stroke="${k}">${inner}</svg>`;
  const shapes = new Map();
  function shape(id) {
    if (shapes.has(id)) return shapes.get(id);
    const f = byId.get(id); let d = '';
    if (f) {
      // Keep the mainland and what lies near it, so far-off islands do not shrink the outline.
      const parts = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      const p = parts.map(c => { const g = { type: 'Polygon', coordinates: c }; return { c, a: d3.geoArea(g), m: d3.geoCentroid(g) }; }).sort((a, b) => b.a - a.a), m = p[0].m;
      const g = { type: 'MultiPolygon', coordinates: p.filter(q => q.a > p[0].a / 400 && d3.geoDistance(q.m, m) < Math.max(.12, Math.sqrt(p[0].a) * 1.2)).map(q => q.c) };
      const pr = d3.geoMercator().rotate([-m[0], 0]).fitExtent([[6, 6], [58, 54]], g); d = d3.geoPath(pr).digits(1)(g) || '';
    }
    shapes.set(id, d); return d;
  }
  const country = id => byId.get(id)?.properties.n || 'مكان بعيد';
  // A stamp key is type:rest. Returns what to show for it.
  function describe(s) {
    const [t, a, ...r] = String(s.key).split(':'), b = r.join(':'), c = COLORS[hash(s.key) % COLORS.length];
    if (t === 'c' && Route.COURIERS[a]) { const n = s.n || 0, tier = n >= 50 ? 'ذهبي' : n >= 20 ? 'فضي' : n >= 5 ? 'برونزي' : ''; return { name: Route.COURIERS[a].name, sub: tier || (n ? `${n} من 5` : ''), color: Art.color(a), art: Art.svg(a), frame: n >= 50 ? 2 : n >= 20 ? 1 : 0 }; }
    if (t === 'k') return { name: country(a), sub: s.n > 1 ? `×${s.n}` : 'دولة', color: c, art: svg(`<path fill="#fff" stroke-width="1.400" d="${shape(a)}"/>`) };
    if (t === 'r') return { name: b, sub: RARE[s.rarity] || country(a), color: ['#fff8df', '#cfd9de', '#f2c23c'][s.rarity] || '#fff8df', frame: s.rarity, art: svg(`<path fill="${c}" stroke="none" d="${shape(a)}"/><g stroke="#c8322b"><circle cx="32" cy="30" r="17" stroke-width="2.500"/><circle cx="32" cy="30" r="11" stroke-width="1.500"/><path stroke-width="1.800" d="M3 24c4-3 7 3 11 0M3 30c4-3 7 3 11 0M3 36c4-3 7 3 11 0M50 24c4-3 7 3 11 0M50 30c4-3 7 3 11 0M50 36c4-3 7 3 11 0"/></g><path fill="#c8322b" stroke="none" d="M32 23l2 5 5 .4-4 3.300 1.300 5L32 34l-4.300 2.700 1.300-5-4-3.300 5-.4z"/>`) };
    if (t === 'w') { const m = MISSIONS[+b]; return { name: `أسبوع ${+a.split('-')[1]}`, sub: `إصدار ${a.split('-')[0]}`, color: '#c8322b', art: m?.[1] ? Art.svg(m[1]) : svg(`${letter(14, 14)}${letter(23, 24)}${letter(32, 34)}`) }; }
    if (t === 's' && SPECIAL[a]) { const x = SPECIAL[a]; return { name: x[0], sub: '', hint: x[1], color: x[2], art: svg(x[3]) }; }
    return { name: '', sub: '', color: c, art: svg('') };
  }
  const stamp = (s, cls = '') => { const d = describe(s); return `<div class="stamp f${d.frame || 0} ${cls}" style="--s:${d.color}"${d.hint ? ` title="${esc(d.hint)}"` : ''}><span>${d.art}</span><b>${esc(d.name)}</b><small>${esc(d.sub)}</small></div>`; };
  return { stamp, describe, country, RANKS, PAPERS, MISSIONS, SPECIAL, total: features.length };
};
