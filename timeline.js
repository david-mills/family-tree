'use strict'
/* The timeline: every life in the tree drawn as a bar through time, on one picture you can drag and zoom.
   Tours fly the same picture from person to person. This file loads before app.js and uses its helpers when called. */

const REIGNS = [[1714, 'George I'], [1727, 'George II'], [1760, 'George III'], [1820, 'George IV'], [1830, 'William IV'], [1837, 'Victoria'], [1901, 'Edward VII'], [1910, 'George V'], [1936, 'George VI'], [1952, 'Elizabeth II'], [2022, 'Charles III']]
const WARS = [[1803.4, 1815.5, 'Napoleonic Wars'], [1899.8, 1902.4, 'Boer War'], [1914.6, 1918.9, 'First World War'], [1939.7, 1945.7, 'Second World War']]
/* Colours for the picture by day and, during a tour, by night. "deep" is the direct line of each grandparent, "pale" is their
   wider family, and "trunk" is the person whose line it is, with their descendants. */
const TONE = {
  light: { bg: '#f8f7f1', name: ['#94651a', '#2f7a3d', '#2b6d9c', '#ad4a4c'], ink: '#26302a', soft: '#5d6459', grid: '#e6e6da', wire: '#aeb0a0', lit: '#26362e', plain: '#e1e1d6', trunk: '#2f6b4f', deep: ['#cf9a45', '#64b070', '#5fa3d3', '#de7f80'], pale: ['#ece5d8', '#dfe9dd', '#dde6ec', '#f0e1e0'], onDeep: '#26302a', onPale: '#26302a', war: '#b8544a', gold: '#dc9a10', sel: '#26362e', onSel: '#ffffff' },
  dark: { bg: '#161d19', name: ['#dcc298', '#a6d6ac', '#a0c9e6', '#edb3b3'], ink: '#eef0e6', soft: '#a4ab9c', grid: '#232c26', wire: '#56635a', lit: '#f6f4e6', plain: '#5b665d', trunk: '#8fd3ae', deep: ['#dcc298', '#a6d6ac', '#a0c9e6', '#edb3b3'], pale: ['#6b6351', '#516a56', '#50687b', '#7b5a5a'], onDeep: '#1b231e', onPale: '#eef0e6', war: '#e58072', gold: '#f3bb3d', sel: '#fffefa', onSel: '#161d19' }
}
const ROOM = 26, RULER = 40, TALL = 2.6   // years kept clear after a short life for its name; height of the strip of years; how many rows a direct-line life takes among everyone else
let R = null, tour = null, scope = 0   // scope: 0 shows everyone, or the id of the one person whose direct line is shown
const tourAt = {}             // where each tour was left, so it can be picked up again

/* One person's direct line: them, every ancestor and every descendant. "g" counts generations back (minus is forward),
   and "c" is which of their four grandparents an ancestor comes through. */
function directLine(id) {
  const m = new Map(), up = (p, g, c) => { if (!p || m.has(p.id)) return; m.set(p.id, { g, c }); [p.father, p.mother].forEach((i, n) => up(get(i), g + 1, g === 0 ? n * 2 : g === 1 ? c + n : c)) }
  const down = (p, g) => { for (const k of kidsOf(p.id)) if (!m.has(k.id)) { m.set(k.id, { g, c: -1 }); down(k, g - 1) } }, p = get(id) || data.people[0]
  up(p, 0, -1); down(p, -1)
  m.names = [0, 1, 2, 3].map(c => { const a = [...m].filter(([, w]) => w.c === c).sort((x, y) => (x[1].g === 1 ? 9 : x[1].g) - (y[1].g === 1 ? 9 : y[1].g))[0]; const x = a && get(a[0]); return x ? x.maiden || plain(x.name).split(' ').at(-1) : '' })
  return m
}

/* ---------- where everyone goes ----------
   Across is time. Down is family: a child sits between its father above and its mother below, with the father's
   people above him and the mother's below her. Lives that never overlapped in time share rows, which keeps it compact. */
function riverLayout() {
  const who = directLine(scope || data.root), only = scope ? new Set([...who.keys(), ...matesOf(get(scope)).map(x => x.id)]) : null, tall = p => !only && who.has(p.id) ? TALL : 1
  const span = [...Life.values()].filter(v => !only || only.has(v.p.id)), T0 = Math.floor((Math.min(...span.map(v => v.b)) - 12) / 10) * 10, T1 = Math.ceil(NOW) + (only ? 14 : 3), n = T1 - T0 + 1
  const taken = new Set(only ? data.people.filter(p => !only.has(p.id)).map(p => p.id) : []), byB = (a, b) => Life.get(a.id).b - Life.get(b.id).b
  const fresh = l => l.filter(x => x && !taken.has(x.id)), take = l => { l.forEach(x => taken.add(x.id)); return l }
  /* A block is a set of lives with fixed rows between them, plus the outline of its top and bottom edge for every year. */
  const leaf = p => {
    const v = Life.get(p.id), h = tall(p), b = { at: [[p.id, 0]], kh: h, top: new Float32Array(n).fill(1e9), bot: new Float32Array(n).fill(-1e9), key: 0 }
    for (let i = Math.max(0, Math.floor(v.b) - 4 - T0); i <= Math.min(n - 1, Math.ceil(Math.max(v.end, v.b + ROOM)) + 1 - T0); i++) { b.top[i] = 0; b.bot[i] = h }
    return b
  }
  /* Stack blocks downwards in order. Each slides up until it meets a life above it that was alive at the same time. */
  const stack = (parts, id) => {
    const out = parts[0]; let last = out.key + out.kh
    for (const b of parts.slice(1)) {
      let dy = last - b.key
      for (let i = 0; i < n; i++) if (b.top[i] < 1e9 && out.bot[i] > -1e9) dy = Math.max(dy, out.bot[i] - b.top[i])
      for (const a of b.at) out.at.push([a[0], a[1] + dy])
      for (let i = 0; i < n; i++) { if (b.top[i] < 1e9) out.top[i] = Math.min(out.top[i], b.top[i] + dy); if (b.bot[i] > -1e9) out.bot[i] = Math.max(out.bot[i], b.bot[i] + dy) }
      last = b.key + b.kh + dy
    }
    if (id) { out.key = out.at.find(a => a[0] === id)[1]; out.kh = tall(get(id)) }
    return out
  }
  /* One person with each husband or wife, and their children between them. */
  function nest(s) {
    const fams = new Map()
    for (const k of take(fresh(kidsOf(s.id))).sort(byB)) { const o = k.father === s.id ? k.mother : k.father, key = get(o) ? o : 0; fams.set(key, [...(fams.get(key) || []), k]) }
    for (const o of fresh(wedTo(s))) if (!fams.has(o.id)) fams.set(o.id, [])
    const fam = [...fams].map(([o, ks]) => ({ o: get(o) && !taken.has(o) ? take([get(o)])[0] : null, ks }))
    const mate = o => fresh([get(o.father), get(o.mother)]).length ? pedigree(o) : nest(o), own = leaf(s), parts = []
    fam.forEach((f, i) => {
      const ks = f.ks.map(nest)
      if (s.sex === 'F' && f.o && !i) parts.push(mate(f.o), ...ks, own)
      else { if (!i) parts.push(own); parts.push(...ks); if (f.o) parts.push(mate(f.o)) }
    })
    return fam.length ? stack(parts, s.id) : own
  }
  /* A person's father and his people, then the person among their brothers and sisters, then the mother and hers. */
  function pedigree(p) {
    const [f, m] = [get(p.father), get(p.mother)].map(x => x && !taken.has(x.id) ? x : null); take([f, m].filter(Boolean))
    const group = [p, ...take(fresh(sibsOf(p)))].sort(byB)
    return stack([...(f ? [pedigree(f)] : []), ...group.map(nest), ...(m ? [pedigree(m)] : [])], p.id)
  }
  const root = get(scope) || get(data.root) || data.people[0]; take([root]); let all = pedigree(root)
  for (const p of [...data.people].sort(byB)) if (!taken.has(p.id)) { take([p]); all = stack([all, pedigree(p)]) }
  const y0 = Math.min(...all.at.map(a => a[1])), at = new Map(all.at.map(([id, y]) => [id, { p: get(id), v: Life.get(id), y: y - y0, h: tall(get(id)) }]))
  /* Each family gets one upright line, just before its first child, with a short arm out to every child. */
  const fams = new Map()
  for (const p of data.people) { if (!at.has(p.id)) continue; const ps = [p.father, p.mother].filter(i => at.has(i)); if (!ps.length) continue; const k = ps.join('|'); if (!fams.has(k)) fams.set(k, { ps, ks: [] }); fams.get(k).ks.push(p.id) }
  for (const p of data.people) for (const o of wedTo(p)) if (p.id < o.id && at.has(p.id) && at.has(o.id) && ![...fams.values()].some(f => f.ps.includes(p.id) && f.ps.includes(o.id))) fams.set('w' + p.id + '|' + o.id, { ps: [p.id, o.id], ks: [] })
  for (const f of fams.values()) f.t = f.ks.length ? Math.min(...f.ks.map(i => Life.get(i).b)) - 1.2 : Math.max(...f.ps.map(i => Life.get(i).b)) + 24
  const finds = data.highlights.filter(h => at.has(h.person)).map(h => { const v = Life.get(h.person); return { id: h.person, t: clamp(v.b + .5, stamp(h.date) || (v.b + v.end) / 2, v.end - .3) } })
  /* where to write each grandparent's surname: beside the earliest people of that line */
  const lines = [0, 1, 2, 3].map(c => { const own = [...at.values()].filter(a => who.get(a.p.id)?.c === c).sort((a, b) => a.v.b - b.v.b).slice(0, 6), name = who.names[c]; return own.length && name ? { name, c, t: own[0].v.b, top: Math.min(...[...at.values()].filter(a => who.get(a.p.id)?.c === c).map(a => a.y)), y: own.reduce((s, a) => s + a.y + a.h / 2, 0) / own.length } : null }).filter(Boolean)
  return { T0, T1, rows: Math.max(...[...at.values()].map(a => a.y + a.h)), who, at, list: [...at.values()], fams: [...fams.values()], finds, lines }
}

/* ---------- the view ---------- */
function timelineView() {
  if (!data.people.length) return treeView()
  main.innerHTML = '<div id="river"><canvas tabindex="0" role="application" aria-label="Timeline of the whole family, ' + data.people.length + ' lives. Arrow keys move between relatives, plus and minus zoom. The People tab lists everyone."></canvas>'
    + '<div class="deck"><div class="scope" role="group" aria-label="Who to show"></div><button class="btn dark play" data-act="tours"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>Take a tour</button></div><div id="tour" hidden></div></div>'
  if (!get(scope)) scope = 0
  const cv = $('#river canvas')
  R = { cv, ctx: cv.getContext('2d'), ...riverLayout(), cam: { t: 0, y: 0, z: 1 }, sel: 0, lit: null, near: null, mix: 1, gone: null, tone: 'light', wid: new Map(), hx: null }
  const h = document.createElement('canvas'); h.width = h.height = 8; const g = h.getContext('2d'); g.strokeStyle = '#ffffff8c'; g.lineWidth = 2.2; g.beginPath(); for (const o of [-8, 0, 8]) { g.moveTo(o, 8); g.lineTo(o + 8, 0) } g.stroke(); R.hatch = R.ctx.createPattern(h, 'repeat')
  riverSize(); Object.assign(R.cam, riverWhole(1)); riverGestures(); riverDeck(); riverPaint()
}
/* The switch between everyone and one direct line. It offers the home person's line unless another has been chosen. */
function riverDeck() { const p = get(scope) || get(data.root); $('.scope').innerHTML = [[0, 'Everyone'], [p.id, owns(p) + ' line']].map(([id, t]) => '<button data-act="scope" data-id="' + id + '" aria-pressed="' + (scope === id) + '">' + esc(t) + '</button>').join('') }
/* Change who is shown. Lives in both pictures slide to their new rows; the others fade away or in. */
function riverScope(id, still) {
  if (id === scope || !R?.cv.isConnected) return; const old = R.list, kOld = sy(R.cam.z), yOld = a => R.H / 2 + (a.y - R.cam.y) * kOld, was = new Map(old.map(a => [a.p.id, [yOld(a), a.h * kOld]]))
  scope = id; cancelAnimationFrame(R.raf); R.coast = 0; Object.assign(R, riverLayout(), { hx: null }); riverSize(); Object.assign(R.cam, riverWhole(1)); riverDeck()
  if (still || matchMedia('(prefers-reduced-motion:reduce)').matches) { R.mix = 1; return riverPaint() }
  const k = sy(R.cam.z), row = ([y, h]) => [R.cam.y + (y - R.H / 2) / k, h / k]
  for (const a of R.list) a.from = was.has(a.p.id) ? row(was.get(a.p.id)) : null
  R.gone = old.filter(a => !R.at.has(a.p.id)).map(a => { const [y, h] = row(was.get(a.p.id)); return { ...a, y, h, from: null } })
  const t0 = performance.now(), step = now => { if (!R?.cv.isConnected) return; const u = clamp(0, (now - t0) / 750, 1); R.mix = 1 - (1 - u) ** 3; if (u >= 1) R.gone = null; riverDraw(); if (u < 1) R.raf = requestAnimationFrame(step); else drawTools() }
  R.mix = 0; R.raf = requestAnimationFrame(step)
}
/* the row and height of a life now, and the middle of it */
const rowOf = a => a.from && R.mix < 1 ? a.from[0] + (a.y - a.from[0]) * R.mix : a.y, tallOf = a => a.from && R.mix < 1 ? a.from[1] + (a.h - a.from[1]) * R.mix : a.h, midOf = a => rowOf(a) + tallOf(a) / 2
function riverSize() {
  const dpr = Math.min(devicePixelRatio || 1, 2.5), W = R.cv.clientWidth, H = R.cv.clientHeight
  R.cv.width = W * dpr; R.cv.height = H * dpr; Object.assign(R, { W, H, dpr, head: $('header').offsetHeight || R.head || 54 })
  const f = riverFree(1); R.ppy = f.w / (R.T1 - R.T0); R.rowFit = Math.min(30, f.h / R.rows)
  /* Zooming in grows the rows faster than the years, so a readable row still shows most of a lifetime across the screen. */
  R.pow = R.rowFit > 20 || R.ppy > 5 ? 1 : clamp(.2, Math.log(5.4 / R.ppy) / Math.log(24 / R.rowFit), 1.3); R.zMax = Math.max(2.5, 40 / R.rowFit)
}
function riverResize() { if (!R?.cv.isConnected) return; const z = R.cam.z; riverSize(); R.cam.z = clamp(1, z, R.zMax); if (selected) riverFrame([selected]); else if (tour?.scene) climbPaint(); else if (tour) tourShow(tour.i); else { riverClamp(); riverPaint() } }
const sx = z => R.ppy * z ** R.pow, sy = z => R.rowFit * z
/* The part of the picture not covered by the header, the tabs, a person's page or the tour card. */
function riverFree(base) {
  const w = wide(), top = (tour && !base ? 4 : R.head) + RULER; let l = 0, r = 0, b = w ? 12 : $('nav').offsetHeight || 58; if (base || !tour && sheet.hidden) b += 62   // the switch and the tour button
  if (!base && tour) { const c = $('#tour'); if (w) l = c.offsetWidth + 24; else b = c.offsetHeight }
  else if (!base && !sheet.hidden) { if (w) r = sheet.offsetWidth + 20; else b = Math.min(sheet.offsetHeight, R.H * .5) }
  return { x: l + 8, y: top + 8, w: Math.max(80, R.W - l - r - 16), h: Math.max(80, R.H - top - b - 16) }
}
/* The camera that puts a year and a row in the middle of the free part of the picture. */
const riverAim = (t, y, z, f = riverFree()) => ({ z, t: t - (f.x + f.w / 2 - R.W / 2) / sx(z), y: y - (f.y + f.h / 2 - R.H / 2) / sy(z) })
const riverWhole = base => riverAim((R.T0 + R.T1) / 2, R.rows / 2, 1, riverFree(base))
const riverZoomed = () => !!R && R.cam.z > 1.04
function riverFit() { riverFly(riverWhole(!tour)) }
function riverClamp() {
  const f = riverFree(1), c = R.cam, give = .6 * clamp(0, c.z - 1, 1)
  const hold = (v, lo, hi, k, a, size, mid) => { const min = lo + (mid - a - size * give) / k, max = hi + (mid - a - size + size * give) / k; return min > max ? (min + max) / 2 : clamp(min, v, max) }
  c.t = hold(c.t, R.T0, R.T1, sx(c.z), f.x, f.w, R.W / 2); c.y = hold(c.y, 0, R.rows, sy(c.z), f.y, f.h, R.H / 2)
}
/* Zoom about a point on the screen, so whatever is under the finger or the pointer stays there. */
function riverZoomAt(z, px, py) {
  const c = R.cam; z = clamp(1, z, R.zMax); const t = c.t + (px - R.W / 2) / sx(c.z), y = c.y + (py - R.H / 2) / sy(c.z)
  return { z, t: t - (px - R.W / 2) / sx(z), y: y - (py - R.H / 2) / sy(z) }
}
function riverZoom(by) { const f = riverFree(); riverFly(riverZoomAt(R.cam.z * by, f.x + f.w / 2, f.y + f.h / 2), 260, 1) }
function riverFly(to, ms, held) {
  const from = { ...R.cam }, t0 = performance.now(); cancelAnimationFrame(R.raf); R.coast = 0
  const far = Math.hypot((to.t - from.t) * sx(from.z), (to.y - from.y) * sy(from.z)) / Math.hypot(R.W, R.H), lift = clamp(0, (far - .7) * .3, .65)
  ms ??= 520 + 520 * Math.min(1, far)
  const done = () => { Object.assign(R.cam, to); if (held) riverClamp(); riverDraw(); drawTools() }
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return done()
  /* A long flight pulls back first, so you can see where you are going. */
  const step = now => {
    if (!R?.cv.isConnected) return; const u = clamp(0, (now - t0) / ms, 1), e = u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2
    if (u >= 1) return done()
    R.cam.z = Math.max(1, Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e) * (1 - lift * Math.sin(Math.PI * e)))
    R.cam.t = from.t + (to.t - from.t) * e; R.cam.y = from.y + (to.y - from.y) * e; riverDraw(); R.raf = requestAnimationFrame(step)
  }
  R.raf = requestAnimationFrame(step)
}
/* Bring some people into view. One person keeps the zoom you chose if their name can be read at it. */
function riverFrame(ids, gentle) {
  const f = riverFree(), its = ids.map(i => R.at.get(i)).filter(Boolean); if (!its.length) return riverFit()
  const t0 = Math.min(...its.map(i => i.v.b)) - 3, t1 = Math.max(...its.map(i => Math.max(i.v.end, i.v.b + ROOM))) + 2, y0 = Math.min(...its.map(i => i.y)), y1 = Math.max(...its.map(i => i.y + i.h)), h1 = Math.max(...its.map(i => i.h))
  const zx = (f.w * .92 / (t1 - t0) / R.ppy) ** (1 / R.pow), zy = f.h * .82 / ((y1 - y0) * R.rowFit), c = R.cam
  const z = clamp(1, its.length > 1 ? Math.min(zx, zy, 30 / R.rowFit) : Math.min(Math.max(c.z, 25 / h1 / R.rowFit), Math.max(zx, 19 / h1 / R.rowFit)), R.zMax)
  if (gentle && its.length === 1 && sy(c.z) * h1 >= 15) {   // already easy to see: leave the picture where it is
    const X = t => R.W / 2 + (t - c.t) * sx(c.z), y = R.H / 2 + (midOf(its[0]) - c.y) * sy(c.z)
    if (y > f.y + 16 && y < f.y + f.h - 16 && X(t1) > f.x + 130 && X(t0) < f.x + f.w - 150) return riverPaint()
  }
  riverFly(riverAim((t0 + t1) / 2, (y0 + y1) / 2, z, f))
}
/* Light one person with all their ancestors and descendants, or light a group. Everyone else steps back. */
function riverGlow(ids, kin) {
  if (!ids?.length) { R.lit = R.near = null; return }
  const lit = new Set(ids), near = new Set(ids)
  if (kin) {
    const p = get(ids[0]), up = x => { for (const a of [get(x.father), get(x.mother)]) if (a && !lit.has(a.id)) { lit.add(a.id); up(a) } }, down = x => { for (const k of kidsOf(x.id)) if (!lit.has(k.id)) { lit.add(k.id); down(k) } }
    up(p); down(p); lit.forEach(i => near.add(i)); for (const x of [...matesOf(p), ...sibsOf(p)]) near.add(x.id); for (const x of matesOf(p)) lit.add(x.id)
  }
  R.lit = lit; R.near = near
}
function riverSelect(id, fresh) {
  if (!R?.cv.isConnected) return
  if (id && !R.at.has(id)) riverScope(0, 1)
  R.sel = id; riverGlow(id ? [id] : null, 1)
  if (id) riverFrame([id], !fresh); else riverPaint()
  drawTools()
}
const riverPaint = () => { if (R && !R.due) { R.due = 1; requestAnimationFrame(() => { R.due = 0; riverDraw() }) } }

/* ---------- drawing ---------- */
function riverDraw() {
  if (!R?.cv.isConnected) return
  const { ctx, W, H, cam, dpr } = R, c = TONE[R.tone], kx = sx(cam.z), ky = sy(cam.z), X = t => W / 2 + (t - cam.t) * kx, Y = r => H / 2 + (r - cam.y) * ky
  const barOf = it => clamp(1.4, tallOf(it) * ky * .76, 30), top = (tour ? 4 : R.head) + RULER, free = riverFree(), serif = px => px + 'px Georgia,"Times New Roman",serif', sans = px => '500 ' + px + 'px system-ui,sans-serif'
  const wid = (s, px, f) => { const k = (f ? 's' : '') + px + s; let w = R.wid.get(k); if (w === undefined) { ctx.font = f ? sans(px) : serif(px); R.wid.set(k, w = ctx.measureText(s).width) } return w }
  const seg = (x1, y1, x2, y2) => { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2) }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H); ctx.textBaseline = 'alphabetic'; ctx.lineCap = 'butt'
  const tA = cam.t - W / 2 / kx, tB = cam.t + W / 2 / kx, step = [1, 2, 5, 10, 20, 50, 100].find(s => s * kx >= 56) || 100
  /* years, and the wars that cut across them */
  ctx.lineWidth = 1; ctx.strokeStyle = c.grid; ctx.beginPath(); for (let t = Math.ceil(tA / step) * step; t <= tB; t += step) seg(Math.round(X(t)) + .5, top, Math.round(X(t)) + .5, H); ctx.stroke()
  for (const [a, b] of WARS) { ctx.fillStyle = c.war; ctx.globalAlpha = .075; ctx.fillRect(X(a), top, X(b) - X(a), H) }
  /* the surname of each grandparent's line, written large while the whole tree is in view */
  if (ky < 13 && R.lines) { ctx.globalAlpha = clamp(0, (13 - ky) / 5, 1) * (R.lit ? .35 : 1); ctx.textAlign = 'right'; const px = clamp(17, W * .021, 30); ctx.font = 'italic ' + serif(px); for (const l of R.lines) { const w = ctx.measureText(l.name).width, tight = cam.z < 1.05 && X(l.t) - 10 - w < 4; ctx.fillStyle = c.name[l.c]; ctx.fillText(l.name, tight ? w + 8 : X(l.t) - 10, tight ? Y(l.top) + px : Y(l.y) + px * .3) } ctx.textAlign = 'left' }
  /* the lines that join each family */
  const hot = R.lit, wire = (f, on) => {
    const x = X(f.t), ids = on ? [...f.ps, ...f.ks].filter(i => hot.has(i)) : [...f.ps, ...f.ks]; if (x > W + 4 || ids.length < 2 || on && !(f.ps.some(i => hot.has(i)) && (f.ks.some(i => hot.has(i)) || !f.ks.length))) return
    const ys = ids.map(i => Y(midOf(R.at.get(i)))), xr = Math.max(x, ...f.ks.map(i => X(R.at.get(i).v.b))); if (xr < -4 || Math.max(...ys) < top || Math.min(...ys) > H) return
    seg(x, Math.min(...ys), x, Math.max(...ys)); for (const k of f.ks) if (!on || hot.has(k)) { const a = R.at.get(k), y = Y(midOf(a)); seg(x, y, X(a.v.b) + 1, y) }
  }
  /* the direct line's own branches, each in its colour: from both parents to the child who carries the line on */
  const hue = w => !w ? c.wire : w.c < 0 ? c.trunk : c.deep[w.c]
  const branch = f => {
    const ps = f.ps.filter(i => R.who.has(i)), ks = f.ks.filter(i => R.who.has(i)); if (!ps.length || !ks.length) return
    for (const k of ks) { const a = R.at.get(k), w = R.who.get(k), y = Y(midOf(a)), x = X(f.t)
      for (const i of ps) { const u = R.who.get(i); if (u.g !== w.g + 1 && !(u.g <= 0 && w.g < 0)) continue; const yp = Y(midOf(R.at.get(i))), r = Math.min(7, Math.abs(yp - y) / 2, Math.max(0, X(a.v.b) - x)) * Math.sign(yp - y); ctx.strokeStyle = hue(u); ctx.beginPath(); ctx.moveTo(x, yp); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + Math.abs(r), y); ctx.lineTo(X(a.v.b) + 2, y); ctx.stroke() } }
  }
  ctx.globalAlpha = hot ? .3 : ky < 7 ? .4 : .75; ctx.strokeStyle = c.wire; ctx.lineWidth = 1; ctx.beginPath(); for (const f of R.fams) wire(f); ctx.stroke()
  /* each life */
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h) }
  const life = (it, dim, a0 = 1) => {
    const { p, v } = it, bar = barOf(it), kh = tallOf(it) * ky, x1 = X(v.b), x2 = Math.max(X(v.end), x1 + 2.5), yc = Y(midOf(it)); if (yc < top - 20 || yc > H + 20 || X(Math.max(v.end, v.b + ROOM)) < -10 || x1 > W + 10) return
    const w = R.who.get(p.id), direct = !!w, ln = w ? w.c : scope ? -1 : lineOf(p), trunk = w && ln < 0, me = p.id === R.sel, fill = me ? c.sel : trunk ? c.trunk : ln < 0 ? c.plain : direct ? c.deep[ln] : c.pale[ln], on = me || trunk ? c.onSel : ln < 0 ? c.ink : direct ? c.onDeep : c.onPale
    const al = (dim ? .26 : 1) * a0 * (R.mix < 1 && !it.from && a0 === 1 ? R.mix : 1); ctx.globalAlpha = al
    if (v.fade || v.est) {   // a guessed start fades in; a life with no death recorded fades out after its last record
      const g = ctx.createLinearGradient(x1, 0, x2, 0), u = x => clamp(0, (x - x1) / (x2 - x1), 1), a = v.est ? u(x1 + Math.min(8 * kx, (x2 - x1) * .3)) : 0, b = v.fade ? Math.max(a, u(Math.max(X(v.known), x1 + 12))) : 1
      g.addColorStop(0, v.est ? fill + '00' : fill); g.addColorStop(a, fill); g.addColorStop(b, fill); g.addColorStop(1, v.fade ? fill + '00' : fill); ctx.fillStyle = g
    } else ctx.fillStyle = fill
    rr(x1, yc - bar / 2, x2 - x1, bar, Math.min(bar / 2, 5)); ctx.fill()
    if (maybe(p) && bar > 6 && !me) { ctx.fillStyle = R.hatch; ctx.globalAlpha = al * .45; ctx.fill(); ctx.globalAlpha = al }
        if (bar >= 12 && !dim) { ctx.fillStyle = on; ctx.globalAlpha = .3; for (const t of v.marks) ctx.fillRect(X(t) - .5, yc + bar / 2 - Math.min(4, bar * .22), 1, Math.min(4, bar * .22)); ctx.globalAlpha = al }
    if (kh < 9.5 || a0 < 1) return
    /* the name stays in view while its bar runs off the left edge; a life too short to hold its name has it written after */
    const px = Math.round(clamp(9.5, bar * .66, 15) * 2) / 2, names = [plain(p.name), short(p.name), first(p)], lx = Math.max(x1 + 6, Math.min(free.x + 6, x2 - 60)), inside = x2 - lx - 6
    const fit = names.find(n => wid(n, px) <= inside)
    if (fit) {
      ctx.font = serif(px); ctx.fillStyle = on; ctx.fillText(fit, lx, yc + px * .34)
      const d = dates(p), dp = Math.round(px * .8 * 2) / 2; if (d && bar >= 14 && lx + wid(fit, px) + 9 + wid(d, dp, 1) <= x2 - 6) { ctx.font = sans(dp); ctx.globalAlpha *= .68; ctx.fillText(d, lx + wid(fit, px) + 9, yc + px * .32) }
    } else {
      const room = X(Math.max(v.end, v.b + ROOM)) - x2 - 9, after = names.find(n => wid(n, px) <= room)
      if (after) { ctx.font = serif(px); ctx.fillStyle = c.ink; ctx.fillText(after, x2 + 6, yc + px * .34) }
    }
  }
  if (R.gone) for (const it of R.gone) life(it, 0, .999 * (1 - R.mix))
  for (const it of R.list) if (R.near ? !R.near.has(it.p.id) : !R.who.has(it.p.id)) life(it, R.near ? 1 : 0)
  if (!hot) { ctx.globalAlpha = 1; ctx.lineWidth = clamp(1.6, ky * TALL * .24, 3); for (const f of R.fams) branch(f) }
  if (hot) { ctx.globalAlpha = 1; ctx.strokeStyle = c.lit; ctx.lineWidth = 2; ctx.beginPath(); for (const f of R.fams) wire(f, 1); ctx.stroke() }
  for (const it of R.list) if (R.near ? R.near.has(it.p.id) : R.who.has(it.p.id)) life(it, 0)
  /* gold dots: the finds worth reading */
  /* once names are showing, a dot sits on the top edge of its bar like a pin, clear of the name */
  for (const f of R.finds) { const a = R.at.get(f.id), bar = barOf(a), names = tallOf(a) * ky >= 9.5, rad = clamp(2.4, bar * .34, names ? 4.5 : 6.5), x = X(f.t), y = Y(midOf(a)) - (names ? bar / 2 - 1 : 0); if (x < -9 || x > W + 9 || y < top || y > H + 9) continue; ctx.globalAlpha = R.near && !R.near.has(f.id) ? .5 : 1; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fillStyle = c.gold; ctx.fill(); { ctx.lineWidth = rad > 3.2 ? 1.5 : 1.1; ctx.strokeStyle = f.id === R.sel ? c.sel : c.bg; ctx.stroke() } }
  /* whose line this is, named even when the bars are too thin to hold a name */
  const own = R.at.get(scope || data.root); if (own && tallOf(own) * ky < 9.5 && !hot) { const t = first(own.p), x = X(own.v.b), y = Y(midOf(own)); ctx.font = sans(12); const w = ctx.measureText(t).width + 14; ctx.globalAlpha = 1; ctx.fillStyle = c.trunk; rr(x - 4, y - 10, w, 20, 10); ctx.fill(); ctx.fillStyle = c.onSel; ctx.fillText(t, x + 3, y + 4.2) }
  /* the strip of years across the top, with the reigns beneath */
  ctx.globalAlpha = .94; ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, top); ctx.globalAlpha = 1; ctx.strokeStyle = c.grid; ctx.lineWidth = 1; ctx.beginPath(); seg(0, top + .5, W, top + .5); ctx.stroke()
  ctx.fillStyle = c.soft; ctx.font = sans(12); for (let t = Math.ceil(tA / step) * step; t <= tB; t += step) ctx.fillText(t, X(t) + 5, top - 23)
  ctx.font = 'italic ' + serif(12.5)
  REIGNS.forEach(([a, name], i) => { const xa = Math.max(X(a), 0), xb = Math.min(X(REIGNS[i + 1]?.[0] ?? R.T1 + 9), W); if (xb - xa > ctx.measureText(name).width + 14) { ctx.fillText(name, xa + 5, top - 7); if (X(a) > 0) ctx.fillRect(Math.round(X(a)), top - 17, 1, 13) } })
  ctx.font = sans(11); ctx.fillStyle = c.war; for (const [a, b, name] of WARS) if (X(b) - X(a) > ctx.measureText(name).width + 8 && X(b) > 0 && X(a) < W) ctx.fillText(name, X(a) + 4, top + 15)
  /* under the pointer: the year, and how many of the family were alive in it */
  if (R.hx !== null && !R.down) {
    const t = cam.t + (R.hx - W / 2) / kx; if (t > R.T0 && t < NOW + 1) {
      const alive = R.list.filter(i => !i.v.est && i.v.b <= t && (i.v.d ? i.v.d : i.v.living ? NOW : i.v.known) >= t).length, s = Math.floor(t) + (alive ? ' · ' + alive + ' alive' : '')
      ctx.strokeStyle = c.lit; ctx.globalAlpha = .35; ctx.beginPath(); seg(R.hx + .5, top, R.hx + .5, H); ctx.stroke(); ctx.globalAlpha = 1
      ctx.font = sans(12); const w = ctx.measureText(s).width + 16, x = clamp(4, R.hx - w / 2, W - w - 4); ctx.fillStyle = c.lit; rr(x, top - 12, w, 24, 12); ctx.fill(); ctx.fillStyle = c.bg; ctx.fillText(s, x + 8, top + 4.5)
    }
  }
}

/* ---------- touch, mouse and keys ---------- */
function riverHit(px, py) {
  const c = R.cam, kx = sx(c.z), ky = sy(c.z), t = c.t + (px - R.W / 2) / kx, r = c.y + (py - R.H / 2) / ky, slop = Math.max(.5, 12 / ky), pad = 7 / kx; let best = null, d = 1e9
  for (const it of R.list) { const dy = Math.max(0, Math.abs(r - it.y - it.h / 2) - it.h / 2 + .5); if (dy < slop && dy < d && t > it.v.b - pad && t < Math.max(it.v.end, it.v.b + (ky * it.h < 9.5 ? 0 : ROOM * .7)) + pad) { best = it; d = dy } }
  return best
}
function riverGestures() {
  const cv = R.cv, pts = new Map(); let last, moved = 0, vx = 0, vy = 0, when = 0, tap = 0
  const pos = e => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }
  const mid = () => { const a = [...pts.values()]; return { x: a.reduce((s, p) => s + p.x, 0) / a.length, y: a.reduce((s, p) => s + p.y, 0) / a.length, d: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 } }
  cv.onpointerdown = e => { if (e.button) return; cv.setPointerCapture(e.pointerId); cancelAnimationFrame(R.raf); R.coast = 0; if (!pts.size) { moved = vx = vy = 0 } pts.set(e.pointerId, pos(e)); last = mid(); when = e.timeStamp; R.down = 1 }
  cv.onpointermove = e => {
    const p = pos(e)
    if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') { R.hx = p.x; cv.style.cursor = riverHit(p.x, p.y) ? 'pointer' : 'grab'; riverPaint() } return }
    pts.set(e.pointerId, p); const m = mid(), dx = m.x - last.x, dy = m.y - last.y, c = R.cam, dt = Math.max(1, e.timeStamp - when)
    moved += Math.abs(dx) + Math.abs(dy) + Math.abs(m.d - last.d); if (moved < 4) return
    c.t -= dx / sx(c.z); c.y -= dy / sy(c.z); if (m.d && last.d) Object.assign(c, riverZoomAt(c.z * m.d / last.d, m.x, m.y))
    if (pts.size === 1) { vx = vx * .5 + dx / dt * .5; vy = vy * .5 + dy / dt * .5 } else vx = vy = 0
    last = m; when = e.timeStamp; cv.style.cursor = 'grabbing'; riverClamp(); riverPaint()
  }
  cv.onpointerup = cv.onpointercancel = e => {
    if (!pts.delete(e.pointerId)) return; if (pts.size) { last = mid(); return } R.down = 0; cv.style.cursor = 'grab'; drawTools()
    if (e.type === 'pointercancel') return
    if (moved < 8) {
      const p = pos(e), hit = riverHit(p.x, p.y)
      if (hit) return go('p/' + hit.p.id)
      if (e.timeStamp - tap < 380) { tap = 0; return riverFly(riverZoomAt(R.cam.z * 2, p.x, p.y), 300, 1) }
      tap = e.timeStamp; if (selected && !tour) go('timeline'); return
    }
    /* let go while moving and the picture coasts to a stop */
    if (e.timeStamp - when < 60 && Math.hypot(vx, vy) > .25) {
      let t0 = performance.now(); const id = R.coast = Math.random()
      const run = now => { if (!R || R.coast !== id) return; const dt = Math.min(40, now - t0); t0 = now; R.cam.t -= vx * dt / sx(R.cam.z); R.cam.y -= vy * dt / sy(R.cam.z); vx *= .93 ** (dt / 16); vy *= .93 ** (dt / 16); riverClamp(); riverDraw(); if (Math.hypot(vx, vy) > .02) requestAnimationFrame(run) }
      requestAnimationFrame(run)
    }
  }
  cv.onpointerleave = () => { R.hx = null; riverPaint() }
  cv.addEventListener('wheel', e => { e.preventDefault(); cancelAnimationFrame(R.raf); R.coast = 0; const p = pos(e); Object.assign(R.cam, riverZoomAt(R.cam.z * Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .0024) * (e.deltaMode ? 30 : 1)), p.x, p.y)); riverClamp(); riverPaint(); clearTimeout(R.wheel); R.wheel = setTimeout(drawTools, 120) }, { passive: false })
  cv.onkeydown = e => {
    const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (e.key === '+' || e.key === '=') riverZoom(1.6); else if (e.key === '-') riverZoom(1 / 1.6)
    else if (a && !tour) { e.preventDefault(); const next = selected ? riverStep(selected, a) : get(data.root); if (next) go('p/' + next.id) }
  }
}
/* Arrow keys: left to a parent, right to a child, up and down to whoever was alive nearest above or below. */
function riverStep(id, [dx, dy]) {
  const p = get(id), me = R.at.get(id)
  if (dx < 0) return get(p.father) || get(p.mother)
  if (dx > 0) { const ks = kidsOf(id); return ks.find(k => R.who.has(k.id)) || ks.sort((a, b) => Life.get(a.id).b - Life.get(b.id).b)[0] }
  const t = Math.min(me.v.b + 20, (me.v.b + me.v.end) / 2); return R.list.filter(i => (i.y - me.y) * dy > 0 && i.v.b <= t + 15 && i.v.end >= t - 15).sort((a, b) => Math.abs(a.y - me.y) - Math.abs(b.y - me.y))[0]?.p
}
const timeHelp = () => toast('Every bar is a life, set out in time. The bold, coloured bars are ' + owns(get(data.root)) + ' direct line, joined parent to child. Drag to move, pinch or scroll to zoom, and tap anyone to read their story. Gold dots mark the best finds.', btn('Got it', 'gotIt'), 0)

/* ---------- tours ----------
   A tour is a list of stops. Each stop says who to show and what to say about them.
   The family story is made from the "highlights" list in the family file, so a new find added there joins the tour.
   A tour from one person climbs their own tree, and lives in climb.js. */
const cap = s => s[0].toUpperCase() + s.slice(1), owns = p => first(p) + '’s'
const findStop = (h, chapter) => { const p = get(h.person); return { chapter: chapter || h.chapter || '', title: h.title, sub: [plain(p.name), relation(p), h.date, h.place].filter(Boolean).join(' · '), text: paras(h.text), doc: h.doc, person: p.id, ids: [p.id, ...(h.with || []).filter(get)], kin: 1 } }
function storyTour() {
  const T = data.tour || {}, root = get(data.root), name = plain(root.name).split(' ').at(-1), old = [...Life.values()].filter(v => !v.est).sort((a, b) => a.b - b.b)[0]
  const stops = [{ chapter: 'Start', title: T.title || 'The ' + name + ' family story', whole: 1, text: paras(T.intro || 'This is everyone found so far: ' + data.people.length + ' people, from ' + plain(old.p.name) + ', born in ' + Math.floor(old.b) + ', to today. Each bar is one life. The gold dots are the best stories, and this tour visits each of them in turn.') }]
  for (const h of data.highlights) if (get(h.person)) stops.push(findStop(h))
  stops.push({ chapter: 'End', title: T.endTitle || 'The story so far', whole: 1, text: paras(T.outro || 'Those are the best finds so far. Close the tour and tap anyone to read their life, or start a tour from any person to meet their ancestors and descendants.') })
  return { title: T.title || 'The ' + name + ' family story', stops }
}
function tourOpen(id) {
  if (tour?.key === id) return tourShow(tour.i)
  if (tour) tourClose()
  const t = id ? personTour(id) : data.highlights.length ? storyTour() : personTour(data.root)
  tour = { ...t, key: id, i: clamp(0, tourAt[id] || 0, t.stops.length - 1) }
  document.body.classList.add('touring'); toastBox.hidden = true; R.tone = 'dark'; $('#tour').hidden = false; if (tour.scene) climbOpen(); else riverScope(0, 1); tourShow(tour.i, 1)
}
function tourClose() {
  if (!tour) return; if (tour.scene) climbClose(); tour = null; document.body.classList.remove('touring')
  if (R?.cv.isConnected) { R.tone = 'light'; $('#tour').hidden = true; R.sel = 0; riverGlow(null); riverPaint() }
}
function tourShow(i, fresh) {
  const t = tour, n = t.stops.length; i = clamp(0, i, n - 1); const was = t.i, s = t.stops[i], box = $('#tour'), d = data.docs.find(x => x.id === s.doc)
  t.i = tourAt[t.key] = i
  box.classList.toggle('climbing', !!t.scene)
  box.innerHTML = '<div class="tour-top"><button data-act="tourChapters" aria-label="Choose a chapter">' + esc(t.title) + (s.chapter ? '<b>' + esc(s.chapter) + '</b>' : '') + '</button>' + btn('×', 'tourEnd', '', 'icon close" aria-label="Close the tour') + '</div>'
    + '<div class="tour-body" aria-live="polite"><h2>' + esc(s.title) + '</h2>' + (s.sub ? '<p class="who">' + esc(s.sub) + '</p>' : '') + (s.way && was === i - 1 ? '<p class="way">' + esc(s.way) + '</p>' : '') + (s.finds || []).map(findCard).join('')
    + (d && hasPic(d) ? '<button class="tour-pic" data-go="d/' + d.id + '"><img data-doc="' + d.id + '" alt="">' + esc(d.title) + '. Tap to read it.</button>' : '')
    + s.text.map(x => '<p class="say">' + esc(x) + '</p>').join('') + (s.person ? '<p>' + btn('Read ' + esc(owns(get(s.person))) + ' life', 'tourPerson', s.person) + '</p>' : '') + '</div>' + (t.scene ? climbWays(s.node) : '')
    + '<div class="tour-foot">' + btn('Back', 'tourStep', -1, 'btn" ' + (i ? '' : 'disabled') + ' aria-label="Previous stop') + '<span><i style="width:' + (i + 1) / n * 100 + '%"></i></span><small>' + (i + 1) + ' of ' + n + '</small>' + btn(i === n - 1 ? 'Finish' : 'Next', 'tourStep', 1, 'btn dark') + '</div>'
  hydrate(box); $('.tour-body', box).scrollTop = 0
  if (t.scene) return climbTo(s, fresh)
  if (fresh) Object.assign(R.cam, riverWhole(1))
  R.sel = s.kin && !s.line ? s.ids[0] : 0; riverGlow(s.whole ? null : s.ids, s.kin)
  if (s.whole) riverFit(); else riverFrame(s.line ? [...R.lit] : s.ids)
}
function tourStep(by) { if (by > 0 && tour.i === tour.stops.length - 1) { tourAt[tour.key] = 0; return tourEnd() } tourShow(tour.i + by) }
function tourEnd() { history.state?.in ? history.back() : go('timeline') }
function tourKey(e) {
  if (e.key === 'ArrowRight' || e.key === 'PageDown') tourStep(1); else if (e.key === 'ArrowLeft' || e.key === 'PageUp') tourStep(-1); else if (e.key === 'Escape') tourEnd(); else return tour.scene ? climbKey(e.key) : false
  return true
}
/* Every tour on offer: up the home person's tree, the best finds, or anyone else's tree. */
function tourMenu() {
  const p = get(scope) || get(data.root), card = (t, sub, act, id = '') => '<button class="row" data-act="' + act + '" data-id="' + id + '"><span>' + esc(t) + '<small>' + esc(sub) + '</small></span></button>'
  modal('Take a tour', card('Climb ' + owns(p) + ' tree', 'Start beside ' + first(p) + ' and climb branch by branch, meeting each ancestor on the way up', 'climb', p.id)
    + (data.highlights.length ? card('The family story', data.highlights.length + ' of the best finds, in order, from right across the family', 'story') : '') + card('Climb someone else’s tree', 'Find a person, then tap “Take the tour” on their page', 'search'))
}
function tourChapters() {
  const seen = new Set(), rows = tour.stops.map((s, i) => seen.has(s.chapter) || !s.chapter ? '' : (seen.add(s.chapter), '<button class="row" data-act="tourGo" data-id="' + i + '"><span>' + esc(s.chapter) + '<small>' + tour.stops.filter(x => x.chapter === s.chapter).length + (tour.stops.filter(x => x.chapter === s.chapter).length === 1 ? ' stop' : ' stops') + '</small></span>' + (tour.stops[tour.i].chapter === s.chapter ? '<small>You are here</small>' : '') + '</button>')).join('')
  modal(esc(tour.title), rows)
}
