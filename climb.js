'use strict'
/* The tour from one person. You stand beside them with their parents just above, their grandparents above those, and so on
   up into the distance. Every step climbs one branch, and the tree grows around you as you go.
   Each generation is drawn half the size of the one below it, so wherever you stand the view ahead looks the same.
   Relationships are told from where the tour began: "your grandfather" is the grandfather of that person. */

/* A node is one person in one place in the tree. s is its size: 1 where the tour starts, halving with each generation up. */
function climbTree(id) {
  const all = [], grow = (p, kid, g, x, y, s, c) => { const n = { p, kid, g, x, y, s, c, v: Life.get(p.id), ups: [], downs: [], find: data.highlights.some(h => h.person === p.id) }; all.push(n); return n }
  const up = n => { if (n.g < 24) [get(n.p.father), get(n.p.mother)].forEach((a, i) => { if (!a) return; const m = grow(a, n, n.g + 1, n.x + (i ? .5 : -.5) * n.s, n.y - n.s, n.s / 2, n.g === 0 ? i * 2 : n.g === 1 ? n.c + i : n.c); m.side = i; n.ups.push(m); up(m) }) }
  const down = n => { const ks = n.g > -12 ? kidsOf(n.p.id).sort((a, b) => Life.get(a.id).b - Life.get(b.id).b) : [], s = n.s * Math.min(.5, 1 / ks.length); ks.forEach((k, i) => { const m = grow(k, n, n.g - 1, n.x + (i - (ks.length - 1) / 2) * 2 * s, n.y + n.s, s, -1); n.downs.push(m); down(m) }) }
  const you = grow(get(id), null, 0, 0, 0, 1, -1); up(you); down(you); return { you, all }
}
const yourKin = n => { const g = Math.abs(n.g), f = n.p.sex === 'F', m = n.p.sex === 'M'; return !g ? 'You' : 'Your ' + (g > 1 ? greats(g - 2) + 'grand' : '') + (n.g > 0 ? (f || !m && n.side ? 'mother' : 'father') : f ? 'daughter' : m ? 'son' : 'child') }
const kinWord = n => n.g > 0 ? (n.side ? 'mother' : 'father') : n.p.sex === 'F' ? 'daughter' : n.p.sex === 'M' ? 'son' : 'child'

function personTour(id) {
  const scene = climbTree(id), { you, all } = scene, p = you.p, who = directLine(id), stops = [], seen = new Set(), name = first(p), ups = all.filter(n => n.g > 0), downs = all.filter(n => n.g < 0), count = l => new Set(l.map(n => n.p.id)).size
  const nUp = count(ups), nDown = count(downs), old = ups.filter(n => !n.v.est).sort((a, b) => a.v.b - b.v.b)[0], people = (n, w) => numWord(n) + ' ' + w + (n === 1 ? '' : 's')
  const visit = (n, chapter) => {
    if (seen.has(n.p.id)) return; seen.add(n.p.id)
    const x = n.p, finds = data.highlights.filter(h => h.person === x.id), d = finds.some(h => h.doc) ? null : data.docs.find(d => d.person === x.id && hasPic(d) && /photograph|letter|obituar|funeral|death of|wedding/i.test(d.title))
    const from = stops.at(-1)?.node, way = !from || from === n.kid || !n.kid ? '' : n.g > 0 ? 'Back down to ' + (n.kid === you ? 'where you started' : first(n.kid.p)) + ', then up to ' + (n.kid === you ? 'your' : pron(n.kid.p)[1]) + ' ' + kinWord(n) + '.' : 'Back to ' + (n.kid === you ? 'where you started' : first(n.kid.p)) + ', then down to ' + (n.kid === you ? 'your' : pron(n.kid.p)[1]) + ' ' + kinWord(n) + '.'
    const text = [bornLine(x), ...(x.story ? [x.story] : [[...familyLines(x), diedLine(x)].join(' ')])].filter(Boolean)
    stops.push({ node: n, chapter, title: plain(x.name), sub: [n === you ? '' : yourKin(n), dates(x), maybe(x) && 'link not yet proved'].filter(Boolean).join(' · '), way, text: text.length ? text : ['Only the name is known so far.'], finds, person: x.id, doc: d?.id })
  }
  visit(you, 'You')
  stops[0].text.unshift('You are seeing the family as ' + plain(p.name) + '. ' + (nUp ? 'Your parents are just above you, and their parents above them. Press Next to climb each branch in turn, or choose your own way up.' : nDown ? 'Nobody is recorded above you yet, so this tour goes down to your children.' : 'No relatives are recorded yet.'))
  /* Straight up one branch to the top, then back to the last fork and up the next. */
  const line = c => (who.names[c] ? 'The ' + who.names[c] + ' line' : c < 2 ? 'Your father’s side' : 'Your mother’s side')
  const walk = n => { visit(n, line(n.c)); n.ups.forEach(walk) }, walkDown = n => { visit(n, 'Your descendants'); n.downs.forEach(walkDown) }
  you.ups.forEach(walk); you.downs.forEach(walkDown)
  if (stops.length > 1) stops.push({ node: you, wide: 1, chapter: 'The whole tree', title: 'Back where you started', sub: plain(p.name), text: ['You have met ' + list([nUp && people(nUp, 'ancestor'), nDown && people(nDown, 'descendant')].filter(Boolean)) + '.' + (old ? ' The furthest back with a known date is ' + plain(old.p.name) + ', born ' + core(old.p.birth) + ', ' + yourKin(old).replace('Your', 'your') + '.' : ''), 'Tap anyone in the tree to go back to them.'] })
  return { title: 'The family, seen as ' + plain(p.name), stops, scene, at: new Map(stops.slice(0, stops.at(-1).wide ? -1 : undefined).map((s, i) => [s.person, i])) }
}

/* ---------- the camera ----------
   cam.s is the size of the generation in front of you, so climbing one step halves it. Between two people the camera
   follows the branch that joins them, zooming about the one point that makes both ends line up. */
let C = null
function climbOpen() {
  const cv = document.createElement('canvas'); cv.id = 'climb'; cv.tabIndex = 0; cv.setAttribute('role', 'application'); cv.setAttribute('aria-label', 'The family tree from where you stand. Up arrow climbs to a parent, down arrow goes back.')
  $('#river canvas').after(cv); C = { cv, ctx: cv.getContext('2d'), cam: null, w: new Map(), hits: [], trail: new Set() }; climbGestures()
}
function climbClose() { if (!C) return; cancelAnimationFrame(C.raf); C.cv.remove(); C = null }
const climbAim = s => ({ x: s.node.x, y: s.node.y, s: s.node.s * (s.wide ? 1.7 : 1), a: s.node.g < 0 ? .3 : s.node.g || !s.node.downs.length ? .73 : s.node.ups.length ? .57 : .3, t: s.node.v.b })
function climbPath(a, b) { const back = n => { const l = []; for (; n; n = n.kid) l.push(n); return l }, A = back(a), B = back(b), fork = A.find(n => B.includes(n)); return [...A.slice(0, A.indexOf(fork) + 1), ...B.slice(0, B.indexOf(fork)).reverse()] }
function climbTo(stop, fresh) {
  const to = climbAim(stop), n = stop.node, prev = C.node; C.node = n; C.stop = stop; C.trail = new Set(stop.wide ? tour.scene.all : climbPath(n, tour.scene.you))
  const from = fresh || !C.cam ? { ...to, s: to.s * 7 } : { ...C.cam }
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) { C.cam = to; return climbPaint() }
  const mids = fresh || !prev ? [] : climbPath(prev, n).slice(1, -1).map(m => ({ x: m.x, y: m.y, s: m.s })), pts = [from, ...mids, to], legs = pts.length - 1, ms = fresh ? 1700 : Math.min(3200, 800 + 380 * legs), t0 = performance.now()
  cancelAnimationFrame(C.raf); C.cam = from
  const step = now => {
    if (!C?.cv.isConnected) return; const u = clamp(0, (now - t0) / ms, 1), e = fresh ? 1 - (1 - u) ** 3 : u < .5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2, i = Math.min(legs - 1, Math.floor(e * legs)), k = e * legs - i, a = pts[i], b = pts[i + 1], q = b.s / a.s, f = q ** k
    /* the share of the straight line between the two people covered so far, when zooming about their shared fixed point */
    const g = Math.abs(q - 1) < 1e-6 ? k : (1 - f) / (1 - q)
    C.cam = u >= 1 ? to : { x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g, s: a.s * f, a: from.a + (to.a - from.a) * e, t: from.t + (to.t - from.t) * e }
    climbDraw(); if (u < 1) C.raf = requestAnimationFrame(step)
  }
  C.raf = requestAnimationFrame(step)
}
const climbPaint = () => { if (C && !C.due) { C.due = 1; requestAnimationFrame(() => { if (C) { C.due = 0; climbDraw() } }) } }
/* The part of the screen the tour card leaves free, and how many pixels one step across and one step up are worth. */
function climbView() {
  const W = C.cv.clientWidth, H = C.cv.clientHeight, card = $('#tour'), l = wide() ? card.offsetWidth + 24 : 0, b = wide() ? 0 : card.offsetHeight - 16, w = W - l, h = H - b
  /* the year sits above the card when there is room; otherwise it takes a strip at the top that the tree keeps clear of */
  const over = l && H - card.offsetHeight > 130, top = over ? 24 : 68
  return { W, H, l, w, h, cx: l + w / 2, U: Math.min(w / 2, 430), over, top, V: (h - top) * .335 }
}

/* ---------- drawing ---------- */
function climbDraw() {
  if (!C?.cv.isConnected || !C.cam) return
  const v = climbView(), { ctx, cam, cv } = C, { W, H } = v, c = TONE.dark, dpr = Math.min(devicePixelRatio || 1, 2.5), top = v.top, ay = top + (v.h - top) * cam.a
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr) }
  const X = x => v.cx + (x - cam.x) * v.U / cam.s, Y = y => ay + (y - cam.y) * v.V / cam.s, hue = n => n.c < 0 ? c.trunk : c.deep[n.c]
  const serif = px => px + 'px Georgia,"Times New Roman",serif', sans = px => '500 ' + px + 'px system-ui,sans-serif'
  const wid = (s, px, f) => { const k = (f ? 1 : 0) + s; let w = C.w.get(k); if (w === undefined) { ctx.font = f ? sans(20) : serif(20); C.w.set(k, w = ctx.measureText(s).width) } return w * px / 20 }
  const cut = (ns, px, room, f) => ns.find(n => n && wid(n, px, f) <= room)
  const box = n => { const k = n.s / cam.s, h = Math.min(v.V * .62, 116) * k ** .65; return { k, x: X(n.x), y: Y(n.y), w: Math.min(1.84 * k * v.U, 330 * k ** .45), h } }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H); ctx.lineCap = 'round'
  /* light falls from the top of the tree */
  const sky = ctx.createRadialGradient(v.cx, -v.h * .1, 0, v.cx, -v.h * .1, v.h); sky.addColorStop(0, '#3d5346'); sky.addColorStop(1, '#161d1900'); ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H)
  const shown = tour.scene.all.map(n => ({ n, b: box(n) })).filter(({ n, b }) => b.k > .035)
  /* branches, thick near you and thin in the distance */
  const fade = b => clamp(0, (b.k - .035) / .07, 1) * (v.over ? 1 : clamp(0, (b.y - b.h / 2 - v.top + 14) / 10, 1))
  for (const pass of [0, 1]) for (const { n, b } of shown) {
    if (!n.kid || C.trail.has(n) && C.trail.has(n.kid) !== !!pass) continue; const on = C.trail.has(n) && C.trail.has(n.kid); if (on !== !!pass) continue
    const a = box(n.kid), dir = n.g > 0 ? -1 : 1, x0 = a.x, y0 = a.y + dir * a.h / 2, x1 = b.x, y1 = b.y - dir * b.h / 2, my = y0 + (y1 - y0) * .55; if (Math.max(y0, y1) < 0 || Math.min(y0, y1) > v.h + 40 || Math.max(x0, x1) < v.l - 40 || Math.min(x0, x1) > W + 40) continue
    ctx.globalAlpha = fade(b) * (on ? 1 : .55); ctx.strokeStyle = hue(n); ctx.lineWidth = clamp(1, (on ? 9 : 6) * b.k ** .7, 14); if (maybe(n.p)) ctx.setLineDash([ctx.lineWidth * 1.6, ctx.lineWidth * 2]); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(x0, my, x1, my, x1, y1); ctx.stroke(); ctx.setLineDash([])
  }
  /* people */
  C.hits = []; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
  for (const { n, b } of shown.sort((a, z) => a.b.k - z.b.k)) {
    const { x, y, w, h, k } = b; if (x + w / 2 < v.l || x - w / 2 > W || y + h / 2 < 0 || y - h / 2 > H) continue
    const here = n === C.node && !C.stop.wide, l = x - w / 2, t = y - h / 2, r = Math.min(14, h * .24), px = clamp(9, 21 * k ** .5, 30), room = w - 14 * Math.min(1, k ** .4) - 4
    const seen = fade(b); if (!seen) continue; C.hits.push({ n, l, t, w, h }); ctx.globalAlpha = seen * clamp(.25, 2.4 - k * .7, 1)
    if (here) { ctx.shadowColor = '#f3bb3d88'; ctx.shadowBlur = 34 } ctx.fillStyle = here ? c.sel : hue(n); ctx.beginPath(); ctx.roundRect ? ctx.roundRect(l, t, w, h, r) : ctx.rect(l, t, w, h); ctx.fill(); ctx.shadowBlur = 0
    if (here) { ctx.strokeStyle = c.gold; ctx.lineWidth = 3; ctx.stroke() }
    if (n.find && h > 14) { ctx.fillStyle = c.gold; ctx.strokeStyle = c.bg; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(l + w - r * .6, t + r * .5, clamp(3.5, 7 * k ** .5, 9), 0, 7); ctx.fill(); ctx.stroke() }
    /* as much as fits: name, then dates, then who they are to you */
    ctx.fillStyle = '#1b231e'; const words = plain(n.p.name).split(' '), one = cut([plain(n.p.name), short(n.p.name)], px, room), lines = one ? [one] : h > px * 2.5 && cut([words.slice(0, -1).join(' '), first(n.p)], px, room) && wid(words.at(-1), px) <= room ? [cut([words.slice(0, -1).join(' '), first(n.p)], px, room), words.at(-1)] : [cut([first(n.p)], px, room)].filter(Boolean)
    if (!lines.length && w > 12) lines.push(first(n.p)[0]); if (!lines.length || h < px * 1.15) continue
    const sp = Math.max(9, px * .68), rows = lines.map(s => [s, px, 0]), add = (s, front) => { if (s && wid(s, sp, 1) <= room && rows.reduce((q, z) => q + z[1] * 1.22, 0) + sp * 1.25 < h - 4) front ? rows.unshift([s, sp, 1]) : rows.push([s, sp, 1]) }
    add(dates(n.p)); add(yourKin(n), 1)
    let yy = y - rows.reduce((q, z) => q + z[1] * 1.22, 0) / 2
    for (const [s, q, f] of rows) { yy += q * 1.22; ctx.font = f ? sans(q) : serif(q); ctx.fillText(s, x, yy - q * .3) }
  }
  /* the year around you, turning back as you climb */
  ctx.textAlign = 'left'; ctx.globalAlpha = 1; const yr = Math.floor(cam.t), big = v.w < 500 ? 27 : 46, reign = [...REIGNS].reverse().find(([y]) => y <= yr)?.[1] || '', step = Math.abs(C.node.g), gone = !step ? 'Where you start' : (step === 1 ? 'One generation ' : cap(numWord(step)) + ' generations ') + (C.node.g > 0 ? 'up' : 'down')
  const lab = [C.node.v.est ? 'about ' + yr : String(yr), [reign, gone].filter(Boolean).join(' · ')], bw = (ctx.font = sans(13), Math.max(wid(lab[0], big), ctx.measureText(lab[1]).width) + 26)
  const bx = v.over ? 34 : v.l + 18, by = v.over ? H - $('#tour').offsetHeight - big - 70 : 0; if (!v.over) { ctx.fillStyle = '#161d19b3'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx - 10, 6, bw, big + 32, 12) : ctx.rect(bx - 10, 6, bw, big + 32); ctx.fill() }
  ctx.fillStyle = c.ink; ctx.font = serif(big); ctx.fillText(lab[0], bx, by + 8 + big); ctx.fillStyle = c.soft; ctx.font = sans(13); ctx.fillText(lab[1], bx, by + big + 28)
}

/* ---------- choosing your own way ---------- */
const climbArrow = d => svg(d > 0 ? 'M12 20V5M6 11l6-6 6 6' : 'M12 4v15M6 13l6 6 6-6')
function climbWays(n) {
  const b = (m, label, d) => { const i = tour.at.get(m.p.id); return i === undefined ? '' : '<button data-act="climbGo" data-id="' + i + '" style="--k:' + (m.c < 0 ? TONE.dark.trunk : TONE.dark.deep[m.c]) + '">' + climbArrow(d) + '<span><small>' + label + '</small>' + esc(first(m.p)) + '</span></button>' }
  const out = [...n.ups.map(m => b(m, cap(kinWord(m)), 1)), n.kid && n.g > 0 ? b(n.kid, n.kid.g ? 'Back down' : 'Back to you', -1) : n.kid ? b(n.kid, 'Back up', 1) : '', ...n.downs.map(m => b(m, cap(kinWord(m)), -1))].join('')
  return out ? '<div class="ways" role="group" aria-label="Choose your own way">' + out + '</div>' : ''
}
function climbKey(k) {
  const n = C.node, to = k === 'ArrowUp' ? (n.g < 0 ? n.kid : n.ups[0]) : k === 'ArrowDown' ? (n.g > 0 ? n.kid : n.downs[0]) : null
  if (to) tourShow(tour.at.get(to.p.id)); return /^Arrow(Up|Down)$/.test(k)
}
function climbGestures() {
  const cv = C.cv, pts = new Map(); let last, moved = 0
  const pos = e => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }, hit = p => C.hits.findLast(h => p.x > h.l - 4 && p.x < h.l + h.w + 4 && p.y > h.t - 4 && p.y < h.t + h.h + 4)
  const mid = () => { const a = [...pts.values()]; return { x: a.reduce((s, p) => s + p.x, 0) / a.length, y: a.reduce((s, p) => s + p.y, 0) / a.length, d: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 } }
  const zoom = (by, p) => { const v = climbView(), c = C.cam, s = clamp(1e-7, c.s / by, 12), ay = v.top + (v.h - v.top) * c.a; c.x += (p.x - v.cx) / v.U * (c.s - s); c.y += (p.y - ay) / v.V * (c.s - s); c.s = s }
  cv.onpointerdown = e => { if (e.button) return; cv.setPointerCapture(e.pointerId); if (!pts.size) moved = 0; pts.set(e.pointerId, pos(e)); last = mid() }
  cv.onpointermove = e => {
    const p = pos(e); if (!pts.has(e.pointerId)) { cv.style.cursor = hit(p) ? 'pointer' : 'grab'; return }
    pts.set(e.pointerId, p); const m = mid(), v = climbView(); moved += Math.abs(m.x - last.x) + Math.abs(m.y - last.y) + Math.abs(m.d - last.d); if (moved < 6) return
    cancelAnimationFrame(C.raf); C.cam = { ...C.cam, x: C.cam.x - (m.x - last.x) * C.cam.s / v.U, y: C.cam.y - (m.y - last.y) * C.cam.s / v.V }; if (m.d && last.d) zoom(m.d / last.d, m); last = m; climbPaint()
  }
  cv.onpointerup = cv.onpointercancel = e => {
    if (!pts.delete(e.pointerId)) return; if (pts.size) { last = mid(); return } if (e.type === 'pointercancel' || moved >= 8) return
    const h = hit(pos(e)), i = h && tour.at.get(h.n.p.id); if (i !== undefined) tourShow(i)
  }
  cv.addEventListener('wheel', e => { e.preventDefault(); cancelAnimationFrame(C.raf); C.cam = { ...C.cam }; zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .0024) * (e.deltaMode ? 30 : 1)), pos(e)); climbPaint() }, { passive: false })
}
