'use strict'
/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
const main = $('main'), sheet = $('aside'), dlg = $('dialog'), tools = $('#tools'), toastBox = $('#toast')
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';')
const year = s => String(s || '').match(/\d{4}/)?.[0] || ''
const uid = () => Math.floor(Math.random() * 1e14) + 1000
const wideQuery = matchMedia('(min-width:860px), (min-width:640px) and (max-height:500px)'), wide = () => wideQuery.matches
const clamp = (a, x, b) => Math.max(a, Math.min(x, b))
const blank = () => ({ people: [], docs: [], events: [], places: {}, root: 0 })
const get = id => byId.get(+id)
const dates = p => { const b = year(p.birth), d = year(p.death); return b && d ? b + '–' + d : b ? 'b. ' + b : d ? 'd. ' + d : '' }
const plain = n => n.replace(/ \(.*?\)/g, '')
const short = n => { const w = plain(n).split(' '); return w.length > 2 ? w[0] + ' ' + w.at(-1) : w.join(' ') }
const link = s => esc(s).replace(/https?:\/\/[^\s]+?(?=[.,;)]?(\s|$))/g, u => { let h = u; try { h = new URL(u.replaceAll('&#38;', '&')).hostname.replace('www.', '') } catch {} return '<a target="_blank" rel="noreferrer" href="' + u + '">' + h + ' ↗</a>' })
const btn = (label, act, id = '', cls = 'btn') => '<button class="' + cls + '" data-act="' + act + '" data-id="' + id + '">' + label + '</button>'
const svg = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'

/* ---------- state ---------- */
let db, data = blank(), byId = new Map(), base = '', example = false, edited = false
let view = '', selected = 0, k = 1, line = -1, kind = '', query = '', scrolls = {}, L
const store = window.seed ? 'mills' : 'archive'

/* ---------- loading, passphrase and storage ---------- */
let hosted = null, cryptoKey = null
/* A family link ends in #open/<passphrase>. Browsers never send that part to the server; it is removed from the address at once. */
const invite = location.hash.startsWith('#open/') ? decodeURIComponent(location.hash.slice(6)) : ''
if (invite) history.replaceState(null, '', '#tree')
const idb = (mode, f) => new Promise((ok, no) => { if (!db) return ok(); const t = db.transaction('trees', mode), r = f(t.objectStore('trees')); t.oncomplete = () => ok(r?.result); t.onabort = t.onerror = () => no(t.error) })
const open = async buf => crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, cryptoKey, buf.slice(12))
const grab = async path => { const r = await fetch('data/' + path + '?v=' + hosted.v); if (!r.ok) throw Error(path); return r }
async function loadHosted() {
  if (!hosted.enc) return (await grab('family.json')).json()
  return JSON.parse(new TextDecoder().decode(await open(await (await grab('family.bin')).arrayBuffer())))
}
async function unlock() {
  const saved = await idb('readonly', s => s.get('key'))
  if (saved?.salt === hosted.salt) { cryptoKey = saved.key; try { return await loadHosted() } catch (e) { if (e.name !== 'OperationError') throw e } }
  const tryPass = async text => {
    const pass = text.trim().toLowerCase().replace(/[\s-]+/g, '-'), salt = Uint8Array.from(atob(hosted.salt), c => c.charCodeAt())
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey'])
    cryptoKey = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: hosted.iter }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    const d = await loadHosted(); await idb('readwrite', s => s.put({ salt: hosted.salt, key: cryptoKey }, 'key')).catch(() => {}); return d
  }
  if (invite) try { return await tryPass(invite) } catch (e) { if (e.name !== 'OperationError') throw e }
  return new Promise((ok, no) => {
    const box = document.createElement('div'); box.className = 'lock'
    box.innerHTML = '<h1>Family Tree</h1><p class="soft">This tree is private. Enter the family passphrase to open it.</p><form><input type="password" autocomplete="current-password" aria-label="Family passphrase" autocapitalize="none" required><button class="btn dark">Open</button><p role="alert"></p></form>'
    document.body.append(box); $('input', box).focus()
    $('form', box).onsubmit = async e => {
      e.preventDefault(); const say = $('[role=alert]', box), b = $('button', box); b.disabled = true; say.textContent = 'Opening…'
      try {
        const d = await tryPass($('input', box).value); box.remove(); ok(d)
      } catch (err) { say.textContent = err.name === 'OperationError' ? 'That passphrase didn’t work. Check it and try again.' : 'Could not load the tree. Check your connection and try again.'; b.disabled = false }
    }
  })
}
async function boot() {
  db = await new Promise(ok => { const r = indexedDB.open('family-archive-v1', 1); r.onupgradeneeded = () => r.result.createObjectStore('trees'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null) }).catch(() => null)
  let latest = window.seed
  if (latest) base = latest.version || ''
  else if (location.protocol.startsWith('http')) {
    const r = await fetch('data/meta.json').catch(() => null)
    if (r?.ok) { hosted = await r.json(); base = hosted.v; latest = hosted.enc ? await unlock() : await loadHosted() }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})
  }
  const mine = await idb('readonly', s => s.get(store)), saved = mine?.data || (mine?.people && mine)
  edited = !!saved; use(saved || latest || blank())
  if (!location.hash) history.replaceState(null, '', '#tree')
  route()
  if (saved && latest && mine.base !== base) toast('A newer version of this tree is available. You have your own edits on this device.', btn('Use the new version', 'useLatest') + btn('Keep my edits', 'keepMine'), 0)
  else if (data.people.length && view === 'tree' && !selected) try { if (!localStorage.tip) treeHelp() } catch {}
  window.latest = latest
}
function use(d) { data = d; data.places ||= {}; byId = new Map(data.people.map(p => [p.id, p])); L = layout() }
async function save() {
  use(data); if (example) return
  try { await idb('readwrite', s => s.put({ base, data }, store)); edited = true } catch { alert('Could not save. Export a backup before leaving.') }
}
const cache = new Map()
function src(d, thumb) {
  if (d.file) return Promise.resolve(d.file)
  if (!d.src || !hosted) return Promise.resolve('')
  const path = (thumb ? 't/' : 'i/') + d.src
  if (!hosted.enc) return Promise.resolve('data/' + path + '.jpg?v=' + hosted.v)
  if (!cache.has(path)) cache.set(path, grab(path + '.bin').then(r => r.arrayBuffer()).then(open).then(b => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))).catch(e => { cache.delete(path); throw e }))
  return cache.get(path)
}
const seen = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; seen.unobserve(e.target); const d = data.docs.find(d => d.id === +e.target.dataset.doc); if (d) src(d, 1).then(u => e.target.src = u).catch(() => e.target.alt = 'Image unavailable offline') }), { rootMargin: '300px' })
const hydrate = r => $$('img[data-doc]', r).forEach(i => seen.observe(i))
function toast(text, acts = '', ms = 5000) { toastBox.innerHTML = esc(text) + (acts ? '<div class="acts">' + acts + '</div>' : ''); toastBox.hidden = false; clearTimeout(toast.t); if (ms) toast.t = setTimeout(() => toastBox.hidden = true, ms) }

/* ---------- who is who: every person gets a place, a family line and a relationship ---------- */
function layout() {
  const cells = [], where = new Map(), root = get(data.root); if (!root) return { cells, where, max: 0, names: [] }
  const kidsOf = new Map(); for (const p of data.people) for (const r of ['father', 'mother']) if (p[r]) kidsOf.set(p[r], [...(kidsOf.get(p[r]) || []), p])
  const kids = id => kidsOf.get(id) || []
  const put = (p, g, c, child) => {
    const cell = { p, g, c, child, up: [], rels: [], below: [] }; cells.push(cell); where.set(p.id, { cell, kind: 'direct' })
    ;['father', 'mother'].forEach((r, i) => { const a = get(p[r]); if (a && !where.has(a.id)) cell.up.push(put(a, g + 1, g === 0 ? i * 2 : g === 1 ? c + i : c, cell)) })
    return cell
  }
  put(root, 0, -1, null)
  const add = (p, cell, kind, n = 0) => { if (where.has(p.id)) return; where.set(p.id, { cell, kind, n }); (cell.g ? cell.rels : kind === 'sib' || kind === 'partner' && !n ? cell.rels : cell.below).push(p); todo.push(p) }
  let todo = []
  for (const cell of [...cells]) { const { father: f, mother: m, id } = cell.p; for (const s of [...(f ? kids(f) : []), ...(m ? kids(m) : [])]) if (s.id !== id) add(s, cell, 'sib') }
  for (const x of kids(root.id)) add(x, cells[0], 'desc', 1)
  while (todo.length) {
    const p = todo.shift(), w = where.get(p.id)
    for (const x of kids(p.id)) {
      for (const o of [get(x.father), get(x.mother)]) if (o && o !== p) add(o, w.cell, 'partner', w.n)
      if (w.kind === 'desc') add(x, w.cell, 'desc', w.n + 1); else add(x, w.cell.child || w.cell, 'cousin', w.n + 1)
    }
  }
  const surname = c => { const x = cells.find(x => x.g === 2 && x.c === c) || cells.find(x => x.g === 1 && x.c === c); return x ? x.p.maiden || plain(x.p.name).split(' ').at(-1) : '' }
  return { cells, where, max: Math.max(...cells.map(c => c.g)), names: [0, 1, 2, 3].map(surname), below: cells[0].below.length }
}
const lineOf = p => L.where.get(p.id)?.cell.c ?? -1
const colour = p => { const c = lineOf(p); return c < 0 ? '#fffefa' : 'var(--c' + c + ')' }
const greats = n => n <= 0 ? '' : n === 1 ? 'great-' : n + '× great-'
function relation(p) {
  const w = L.where.get(p.id), root = get(data.root); if (!w) return ''
  const g = w.cell.g, of = root.name.split(' ')[0] + '’s ', f = p.sex === 'F', m = p.sex === 'M', pick = (a, b, c) => f ? a : m ? b : c
  if (p === root) return 'The home person'
  if (w.kind === 'direct') { const r = w.cell.child.p.mother === p.id ? 'mother' : 'father'; return of + (g > 1 ? greats(g - 2) + 'grand' : '') + r }
  if (w.kind === 'sib') return of + (g === 0 ? pick('sister', 'brother', 'brother or sister') : greats(g - 1) + pick('aunt', 'uncle', 'aunt or uncle'))
  if (w.kind === 'cousin') { const r = g + 1 - w.n; return g === 0 && w.n === 1 && L.where.get((get(p.father) || get(p.mother)).id)?.cell.g === 0 ? of + pick('niece', 'nephew', 'niece or nephew') : of + 'cousin' + (r > 0 ? ', ' + ['', 'once', 'twice'][r] + (r > 2 ? r + ' times' : '') + ' removed' : '') }
  if (w.kind === 'desc') return of + (w.n > 1 ? greats(w.n - 2) + 'grand' : '') + pick('daughter', 'son', 'child')
  return 'Married into the family'
}
const maybe = p => /probable|possible/i.test(p.confidence || '')

/* ---------- the tree: parents always sit directly above their children ---------- */
let tree, quilt, tiles = new Map(), geo = {}
const GAP = 1.5
function treeView() {
  if (!data.people.length) { main.innerHTML = '<div class="empty"><h1>Start your family tree</h1><p class="soft">Add yourself, then follow each branch back in time.</p>' + btn('Add yourself', 'edit', 0, 'btn dark') + btn('Explore an example', 'example') + '</div>'; return }
  main.innerHTML = '<div id="tree"><div id="quilt"></div></div>'
  tree = $('#tree'); quilt = $('#quilt'); tiles.clear(); gestures(); measure(); draw(k)
}
function measure() {
  const cs = getComputedStyle(document.documentElement), box = tree.getBoundingClientRect()
  const full = innerHeight - box.top - (wide() ? 16 : $('nav').offsetHeight), gutter = wide() && innerWidth > 1100 ? 104 : 0
  const rows = L.max + (L.below ? 1 : 0), base = clamp(36, full * .085, 64), h = Math.max(wide() ? 38 : 58, (full - base) / Math.max(rows, 1)), w = tree.clientWidth - gutter - (wide() ? 0 : 8)
  const relw = w > 900 ? .7 : .22
  const weigh = c => c.wt = Math.max(1 + c.rels.length * relw, c.up.reduce((s, x) => s + weigh(x), 0)); weigh(L.cells[0])
  geo = { w, h, base, gutter, pad: wide() ? 0 : 4, total: base + rows * h, below: L.below ? h : 0 }
  const pos = (c, x, w) => { c.x = x; c.w = w; const t = c.up.reduce((s, u) => s + u.wt, 0); c.up.forEach(u => { const uw = w * u.wt / t; pos(u, x, uw); x += uw }) }; pos(L.cells[0], 0, 1)
}
function text(p, w, h) {
  const full = plain(p.name), sm = short(p.name), d = dates(p)
  if (w < 64) {
    const two = w >= 36 && d, size = n => Math.min(16, w * (two ? .4 : .78), h * .93 / (n.length * .53)), n = size(full) >= Math.min(12, size(sm)) ? full : sm
    return { v: 1, s: size(n), html: '<span>' + esc(n) + (two ? '<em>' + d + '</em>' : '') + '</span>' }
  }
  const n = w > 108 ? full : sm, longest = Math.max(...n.split(' ').map(x => x.length))
  return { s: Math.min(w > 200 ? 19 : 17, (w - 10) / (longest * .56)), html: '<span>' + esc(n) + (d && h > 56 && w > 72 ? '<em>' + d + '</em>' : '') + '</span>' }
}
function draw(nk, move) {
  k = nk; const W = geo.w * k, used = new Set(), path = new Set(), out = []
  if (selected) { const w = L.where.get(selected); if (w) { for (let c = w.cell; c; c = c.child) path.add(c.p.id); const up = c => { path.add(c.p.id); c.up.forEach(up) }; if (w.kind !== 'cousin' && w.kind !== 'partner') up(w.cell); w.cell.rels.forEach(r => path.add(r.id)); path.add(selected) } }
  quilt.className = (move ? 'move ' : '') + (selected ? 'sel' : ''); quilt.style.cssText = 'width:' + (W + geo.gutter + geo.pad * 2) + 'px;height:' + geo.total + 'px'
  const tile = (key, p, x, y, w, h, cls, c, lab, dotted) => {
    used.add(key); let e = tiles.get(key)
    if (!e) { e = document.createElement('button'); tiles.set(key, e); quilt.append(e) }
    const t = lab || text(p, w - GAP * 2, h - GAP * 2 - (dotted ? 18 : 0))
    e.className = 't ' + cls + (t.v ? ' v' : '') + (dotted ? ' dotted' : '') + (p && !lab && maybe(p) ? ' maybe' : '') + (p && path.has(p.id) ? ' on' : '') + (p && !lab && p.id === selected ? ' me' : '')
    e.style.cssText = '--k:' + (c < 0 ? 'var(--paper)' : 'var(--c' + c + ')') + ';left:' + (x + GAP) + 'px;top:' + (y + GAP) + 'px;width:' + (w - GAP * 2) + 'px;height:' + (h - GAP * 2) + 'px;font-size:' + (t.s || 12) + 'px'
    if (e._h !== t.html) e.innerHTML = e._h = t.html
    if (lab) { e.dataset.act = 'cell'; e.dataset.id = p.id; delete e.dataset.go; e.setAttribute('aria-label', lab.aria) }
    else { e.dataset.go = 'p/' + p.id; e.setAttribute('aria-label', p.name + (dates(p) ? ', ' + dates(p) : '')) }
  }
  for (const c of L.cells) {
    const x = geo.gutter + geo.pad + c.x * W, w = c.w * W, n = c.rels.length, h = c.g ? geo.h : geo.base, y = geo.total - geo.below - geo.base - c.g * geo.h
    const u = Math.min(110, w / (n + 1.6)), named = n && u >= 19, self = named ? w - n * u : w
    tile('p' + c.p.id, c.p, x, y, self, h, c.g ? '' : 'root', c.c, null, n && !named)
    if (named) c.rels.forEach((r, i) => tile('p' + r.id, r, x + self + i * u, y, u, h, 'rel', c.c))
    else if (n) {
      const fit = Math.floor((w - 6) / 8), what = n + (n > 1 ? ' relatives' : ' relative')
      tile('d' + c.p.id, c.p, x, y + h - 26, w, 26, 'dots' + (path.has(c.p.id) ? ' on' : ''), c.c, { html: '<div>' + (n <= fit ? '<i></i>'.repeat(n) : '<b>+' + n + '</b>') + '</div>', aria: 'Show ' + what + ' of ' + c.p.name })
    }
    if (!c.g && c.below.length) c.below.forEach((r, i) => tile('p' + r.id, r, x + i * w / c.below.length, y + geo.base, w / c.below.length, geo.h, 'rel', 0))
  }
  for (const [key, e] of tiles) if (!used.has(key)) { e.remove(); tiles.delete(key) }
  $('.gens')?.remove()
  if (geo.gutter) { const e = document.createElement('div'); e.className = 'gens'; e.style.cssText = 'position:sticky;left:0;width:0;height:0;z-index:2'
    for (let g = 1; g <= L.max; g++) out.push('<div class="gen" style="top:' + (geo.total - geo.below - geo.base - g * geo.h) + 'px;height:' + geo.h + 'px;background:linear-gradient(90deg,var(--bg) 80%,#f8f7f100)">' + (g === 1 ? 'Parents' : (g > 2 ? (greats(g - 2)[0].toUpperCase() + greats(g - 2).slice(1)) : '') + (g > 2 ? 'grandparents' : 'Grandparents')) + '</div>')
    e.innerHTML = out.join(''); quilt.prepend(e) }
  drawTools()
}
const treeHelp = () => toast('Tap anyone to zoom in and see their family, records and story. Parents sit above their children. Paler tiles and dots are brothers, sisters and cousins. Striped means not yet proved.', btn('Got it', 'gotIt'), 0)
function drawTools() { const zoomed = view === 'tree' && k > 1.05; $('.brand').hidden = zoomed; $('.fit').hidden = !zoomed
  tools.innerHTML = (view === 'tree' && data.people.length ? btn('−', 'zoomOut', '', 'icon" aria-label="Zoom out') + btn('+', 'zoomIn', '', 'icon" aria-label="Zoom in') : '') + btn('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>', 'search', '', 'icon" aria-label="Search people') }
/* Zooming only stretches the width, so all generations stay in view and names get more room. */
const maxK = () => clamp(2, 150 / (geo.w * Math.min(...L.cells.map(c => c.w))), 60)
function zoomTo(nk, ax = tree.clientWidth / 2, move) {
  nk = clamp(1, nk, maxK()); const o = geo.gutter + geo.pad, at = (tree.scrollLeft + ax - o) / (geo.w * k)
  draw(nk, move); tree.scrollTo({ left: at * geo.w * k + o - ax, behavior: 'instant' })
}
function reveal(id) {
  const w = L.where.get(id); if (!w) return draw(k, 1)
  const c = w.cell, n = c.rels.length, rel = w.kind !== 'direct', vis = tree.clientWidth - geo.gutter
  const want = c.g === 0 ? vis : Math.max(Math.min(vis * .9, 190), n ? (n + 1.6) * (rel ? 48 : 34) : 0), from = tree.scrollLeft
  draw(clamp(1, want / (geo.w * c.w), 90), 1)
  const e = tiles.get('p' + id), x = parseFloat(e?.style.left || 0), wd = parseFloat(e?.style.width || 0), y = parseFloat(e?.style.top || 0)
  tree.scrollTo({ left: x + wd / 2 - geo.gutter - vis / 2, top: y + geo.h / 2 - tree.clientHeight / 2, behavior: 'instant' })
}
function gestures() {
  let pinch = 0, drag = null, raf
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
  tree.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { d: dist(e.touches), k } }, { passive: true })
  tree.addEventListener('touchmove', e => { if (e.touches.length !== 2 || !pinch) return; e.preventDefault(); const t = e.touches, d = dist(t), x = (t[0].clientX + t[1].clientX) / 2; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => zoomTo(pinch.k * d / pinch.d, x)) }, { passive: false })
  tree.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = 0 })
  tree.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) { if (!e.deltaX && tree.scrollHeight <= tree.clientHeight + 1) { tree.scrollLeft += e.deltaY; e.preventDefault() } return } e.preventDefault(); zoomTo(k * Math.exp(-e.deltaY * .006), e.clientX - tree.getBoundingClientRect().left) }, { passive: false })
  tree.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, l: tree.scrollLeft, m: 0 } })
  tree.addEventListener('pointermove', e => { if (!drag || !e.buttons) return drag = null; const d = e.clientX - drag.x; if (Math.abs(d) > 5) drag.m = 1; if (drag.m) tree.scrollLeft = drag.l - d })
  tree.addEventListener('click', e => { if (drag?.m) { e.stopPropagation(); e.preventDefault() } drag = null }, true)
}
document.addEventListener('gesturestart', e => e.preventDefault())

/* ---------- one person: relations, records, life ---------- */
const chip = (p, cls = '') => '<button class="p ' + cls + '" style="--k:' + colour(p) + '" data-go="p/' + p.id + '">' + esc(plain(p.name)) + '<em>' + (dates(p) || 'dates unknown') + '</em></button>'
const row = p => '<button class="row" style="--k:' + colour(p) + '" data-go="p/' + p.id + '"><span>' + esc(p.name) + '<small>' + esc([dates(p), p.place].filter(Boolean).join(' · ')) + '</small></span><small>' + esc(relation(p)) + '</small></button>'
const hasPic = d => d.src || /^data:image\/(png|jpeg|webp);base64,/.test(d.file || '')
const pic = d => '<div class="pic">' + (hasPic(d) ? '<img data-doc="' + d.id + '" alt="">' : '<p>' + esc((d.text || d.notes || d.title).slice(0, 160)) + '</p>') + '</div>'
const docCard = (d, who) => '<button class="doc" data-go="d/' + d.id + '">' + pic(d) + '<b>' + esc(d.title) + '</b><small>' + esc([d.date, who && get(d.person)?.name].filter(Boolean).join(' · ')) + '</small></button>'
const byDate = (a, b) => (year(a.date) || 9999) - (year(b.date) || 9999)
function events() {
  const all = [...data.events]
  for (const p of data.people) for (const [b, pl, t] of [['birth', 'place', 'Born'], ['death', 'deathPlace', 'Died']]) if (p[b] || p[pl]) all.push({ person: p.id, date: p[b] || '', place: p[pl] || '', title: t, n: t === 'Born' ? -1 : 1 })
  return all.sort((a, b) => byDate(a, b) || (a.n || 0) - (b.n || 0))
}
function person(id) {
  const p = get(id); if (!p) return go('tree')
  const kids = data.people.filter(x => x.father === id || x.mother === id), partners = [...new Set(kids.flatMap(x => [x.father, x.mother]))].map(get).filter(x => x && x !== p)
  const sibs = data.people.filter(x => x !== p && (p.father && x.father === p.father || p.mother && x.mother === p.mother)), par = [get(p.father), get(p.mother)].filter(Boolean)
  const born = (a, b) => (year(a.birth) || 9999) - (year(b.birth) || 9999), group = (t, l, cls = '') => l.length ? '<small>' + t + '</small><div class="' + cls + '">' + l.map(x => chip(x)).join('') + '</div>' : ''
  const docs = data.docs.filter(d => d.person === id).sort(byDate), life = events().filter(e => e.person === id), full = sheet.classList.contains('full')
  const fact = (t, a) => a.some(Boolean) ? '<div><dt>' + t + '</dt><dd>' + esc(a.filter(Boolean).join(', ')) + '</dd></div>' : ''
  const block = (t, body) => body ? '<section><h3>' + t + '</h3>' + body + '</section>' : '', fold = (t, s) => s ? '<details><summary>' + t + '</summary><div class="body">' + s + '</div></details>' : ''
  sheet.innerHTML = '<div class="grab"><div><h2>' + esc(p.name) + '</h2>' + btn('×', 'close', '', 'icon close" aria-label="Close') + '</div></div><div class="scroll"><span class="kin">' + esc(relation(p)) + '</span><dl class="facts">' + (p.maiden ? fact('Née', [p.maiden]) : '') + fact('Born', [p.birth, p.place]) + fact('Died', [p.death, p.deathPlace]) + '</dl>'
    + (p.confidence ? '<span class="conf' + (maybe(p) ? ' maybe' : '') + '">' + esc(p.confidence) + '</span>' : '')
    + block('Family', '<div class="fam">' + group('Parents', par, 'two') + group(partners.length > 1 ? 'Partners' : 'Partner', partners) + group('Children', kids.sort(born)) + group('Brothers and sisters', sibs.sort(born)) + '</div>' + (par.length + kids.length + sibs.length ? '' : '<p class="soft">No relatives recorded yet.</p>'))
    + block('Records <small>' + (docs.length || '') + '</small>', docs.length ? '<div class="strip">' + docs.map(d => docCard(d)).join('') + '</div>' : '')
    + block('Story', p.story ? '<p class="prose">' + esc(p.story) + '</p>' : '')
    + block('Life', life.length ? '<ul class="life">' + life.map(e => '<li><b>' + (year(e.date) || '—') + '</b><p>' + esc(e.title) + (e.notes ? '. ' + esc(e.notes) : '') + '<br><small>' + esc([e.date, e.place].filter(Boolean).join(' · ')) + '</small>' + (e.id ? ' ' + btn('Edit', 'event', e.id, 'soft" style="font-size:14px;text-decoration:underline') : '') + '</p></li>').join('') + '</ul>' : '')
    + '<section>' + fold('Research notes', link(p.notes || '')) + fold('Sources', link((p.source || '').replace(/(https?:\/\/\S+)\s+/g, '$1\n')))
    + fold('Edit or add to this person', '<div class="acts">' + btn('Edit details', 'edit', id) + (p.father ? '' : btn('Add father', 'addFather', id)) + (p.mother ? '' : btn('Add mother', 'addMother', id)) + btn('Add child', 'addChild', id) + btn('Add record', 'newDoc', id) + btn('Add event', 'newEvent', id) + (id === data.root ? '' : btn('Make home person', 'home', id)) + btn('Remove person', 'removePerson', id) + '</div>') + '</section></div>'
  sheet.hidden = false; document.body.classList.add('open'); sheet.classList.toggle('full', full && !wide()); hydrate(sheet); swipe()
}
function closeSheet() { sheet.hidden = true; sheet.innerHTML = ''; sheet.classList.remove('full'); document.body.classList.remove('open'); selected = 0 }
function swipe() {
  const h = $('.grab', sheet), s = $('.scroll', sheet); let y0 = null, h0, t0, y
  if (wide()) return
  h.onpointerdown = e => { if (e.target.closest('button')) return; y0 = y = e.clientY; h0 = sheet.offsetHeight; t0 = e.timeStamp; h.setPointerCapture(e.pointerId); sheet.classList.add('drag') }
  h.onpointermove = e => { if (y0 === null) return; y = e.clientY; sheet.style.height = clamp(80, h0 + y0 - y, innerHeight - 10) + 'px' }
  h.onpointerup = h.onpointercancel = e => {
    if (y0 === null) return; const d = y - y0, v = d / Math.max(1, e.timeStamp - t0), full = sheet.classList.contains('full'); y0 = null; sheet.classList.remove('drag'); sheet.style.height = ''
    if (Math.abs(d) < 6) sheet.classList.toggle('full'); else if (d < -50 || v < -.4) sheet.classList.add('full'); else if (d > 50 || v > .4) full && d < innerHeight * .55 ? sheet.classList.remove('full') : go('tree')
  }
  s.onscroll = () => { if (s.scrollTop > 24) sheet.classList.add('full') }
}

/* ---------- one record ---------- */
function record(id) {
  const d = data.docs.find(x => x.id === id); if (!d) return go('tree')
  const set = data.docs.filter(x => x.person === d.person).sort(byDate), i = set.indexOf(d), p = get(d.person)
  dlg.className = 'view'
  dlg.innerHTML = '<div><div class="bar"><h2>' + esc(d.title) + '</h2>' + btn('×', 'closeDoc', '', 'icon close" aria-label="Close') + '</div>' + (hasPic(d) ? '<div class="stage"><img alt="Scan of ' + esc(d.title) + '"><p>Loading…</p></div>' : '')
    + '<div class="scroll' + (hasPic(d) ? '' : ' noimg') + '"><p class="soft" style="margin-top:0">' + esc([d.date, d.place].filter(Boolean).join(' · ')) + '</p>' + (/^data:application\/pdf;base64,/.test(d.file || '') ? '<p><a download="record.pdf" href="' + esc(d.file) + '">Download the PDF</a></p>' : '') + (p ? chip(p).replace('style="', 'style="width:100%;') : '')
    + [['text', 'What it says'], ['translation', 'English translation'], ['notes', 'Notes'], ['source', 'Source']].map(([f, t]) => d[f] ? '<section><h3>' + t + '</h3><p class="' + (f === 'text' || f === 'translation' ? 'prose' : '') + '" style="overflow-wrap:anywhere">' + link(d[f]) + '</p></section>' : '').join('')
    + '<section class="acts">' + btn('Edit', 'doc', id) + btn('Remove', 'removeDoc', id) + '</section></div>'
    + '<div class="turn">' + (set.length > 1 ? btn('‹ Previous', 'turn', set[(i + set.length - 1) % set.length].id) + '<small>' + (i + 1) + ' of ' + set.length + '</small>' + btn('Next ›', 'turn', set[(i + 1) % set.length].id) : '') + '</div></div>'
  if (!dlg.open) dlg.showModal()
  const img = $('.stage img'); if (img) { const say = $('.stage p'); src(d, 0).then(u => { img.src = u; img.onload = () => { say.textContent = matchMedia('(hover:hover)').matches ? 'Click or scroll to zoom' : 'Pinch or double-tap to zoom' } }).catch(() => say.textContent = 'This image isn’t available offline'); lens($('.stage'), img, say) }
}
function lens(box, img, say) {
  let s = 1, x = 0, y = 0, pts = new Map(), last, moved = 0, tap = 0
  const set = () => { const w = box.clientWidth, h = box.clientHeight; s = clamp(1, s, 10); x = clamp(w - w * s, x, 0); y = clamp(h - h * s, y, 0); img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')'; if (s > 1) say.hidden = true }
  const at = (n, px, py) => { const r = box.getBoundingClientRect(); px -= r.left; py -= r.top; n = clamp(1, n, 10); x = px - (px - x) * n / s; y = py - (py - y) * n / s; s = n; set() }
  const mid = () => { const a = [...pts.values()], n = a.length; return { x: a.reduce((t, p) => t + p.x, 0) / n, y: a.reduce((t, p) => t + p.y, 0) / n, d: n > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 } }
  box.onpointerdown = e => { box.setPointerCapture(e.pointerId); if (!pts.size) moved = 0; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = mid() }
  box.onpointermove = e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const m = mid(); moved += Math.abs(m.x - last.x) + Math.abs(m.y - last.y) + Math.abs(m.d - last.d); x += m.x - last.x; y += m.y - last.y; if (m.d && last.d) at(s * m.d / last.d, m.x, m.y); else set(); last = m }
  box.onpointerup = box.onpointercancel = e => { pts.delete(e.pointerId); if (pts.size) return last = mid(); if (moved > 8 || e.type === 'pointercancel') return; if (e.pointerType === 'mouse' || e.timeStamp - tap < 350) { at(s > 1.2 ? 1 : 3, e.clientX, e.clientY); tap = 0 } else tap = e.timeStamp }
  box.onwheel = e => { e.preventDefault(); at(s * Math.exp(-e.deltaY * .003), e.clientX, e.clientY) }
}

/* ---------- lists ---------- */
const lines = () => L.names.some(Boolean) ? '<div class="chips" role="group" aria-label="Family line"><button data-act="line" data-id="-1" aria-pressed="' + (line < 0) + '">Everyone</button>' + L.names.map((n, i) => n ? '<button data-act="line" data-id="' + i + '" aria-pressed="' + (line === i) + '">' + esc(n) + '</button>' : '').join('') + '</div>' : ''
const inLine = p => p && (line < 0 || lineOf(p) === line)
function people() {
  main.innerHTML = '<section class="page"><h1>People</h1><div class="search"><input type="search" id="q" placeholder="Name, place or year" aria-label="Search people" autocomplete="off">' + lines() + '</div><div id="hits"></div></section>'
  const q = $('#q'), show = () => { query = q.value; const w = q.value.toLowerCase().split(/\s+/); $('#hits').innerHTML = data.people.filter(p => inLine(p) && w.every(x => [p.name, p.maiden, p.place, p.deathPlace, p.birth, p.death, relation(p)].join(' ').toLowerCase().includes(x))).sort((a, b) => plain(a.name).split(' ').at(-1).localeCompare(plain(b.name).split(' ').at(-1)) || a.name.localeCompare(b.name)).map(row).join('') || '<p class="soft">No one matches. Try fewer letters or a birth surname.</p>' }
  q.value = query; q.oninput = show; show()
}
const kinds = { Newspapers: d => /gazette, \d|news,|newspapers/i.test(d.source), 'Census and 1939': d => /census|1939 register/i.test(d.title), 'Church registers': d => /baptism|burial of|marriage of|second marriage/i.test(d.title), Indexes: d => /index/i.test(d.title), 'War and work': d => /army|letter|sapper|patriot|land army|railway|post office|corporal/i.test(d.title) }
const kindOf = d => Object.keys(kinds).find(n => kinds[n](d)) || 'Other'
function records() {
  const list = data.docs.filter(d => inLine(get(d.person)) && (!kind || kindOf(d) === kind)).sort(byDate), have = [...Object.keys(kinds), 'Other'].filter(n => data.docs.some(d => kindOf(d) === n))
  main.innerHTML = '<section class="page"><h1>Records</h1><div class="search">' + lines() + '<div class="chips" role="group" aria-label="Type of record"><button data-act="kind" data-id="" aria-pressed="' + !kind + '">All types</button>' + have.map(n => '<button data-act="kind" data-id="' + n + '" aria-pressed="' + (kind === n) + '">' + n + '</button>').join('') + '</div></div><p class="soft">' + list.length + (list.length === 1 ? ' record' : ' records') + ', oldest first</p><div class="grid">' + list.map(d => docCard(d, 1)).join('') + '</div></section>'; hydrate(main)
}
function timeline() {
  let dec = ''; const list = events().filter(e => inLine(get(e.person)) && year(e.date))
  main.innerHTML = '<section class="page"><h1>Timeline</h1><div class="search">' + lines() + '</div>' + list.map(e => { const d = year(e.date).slice(0, 3) + '0s', p = get(e.person), h = d !== dec ? '<h2 class="dec">' + (dec = d) + '</h2>' : ''; return h + '<button class="row" style="--k:' + colour(p) + '" data-go="p/' + p.id + '"><span>' + esc(p.name) + '<small>' + esc([e.title, e.place].filter(Boolean).join(' · ')) + '</small></span><small>' + esc(e.date) + '</small></button>' }).join('') + '</section>'
}
function summary() {
  const cite = [], ref = s => { if (!s) return ''; if (!cite.includes(s)) cite.push(s); return ' <sup>[' + (cite.indexOf(s) + 1) + ']</sup>' }
  main.innerHTML = '<section class="page"><h1>' + esc(get(data.root)?.name || 'Family') + ' and family</h1><p>' + btn('Print or save as PDF', 'print') + '</p>' + data.people.map(p => '<h2 style="margin-top:28px">' + esc(p.name) + '</h2><p class="prose">' + esc([p.maiden && 'Birth surname ' + p.maiden + '.', (p.birth || p.place) && 'Born ' + [p.birth, p.place].filter(Boolean).join(', ') + '.', [get(p.father), get(p.mother)].some(Boolean) && 'Parents: ' + [get(p.father), get(p.mother)].filter(Boolean).map(x => x.name).join(' and ') + '.', p.death && 'Died ' + [p.death, p.deathPlace].filter(Boolean).join(', ') + '.', p.story].filter(Boolean).join(' ')) + ref(p.source) + '</p>' + [...data.events, ...data.docs].filter(x => x.person === p.id).sort(byDate).map(x => '<p>' + esc([x.date, x.title].filter(Boolean).join(' · ')) + ref(x.source) + '</p>').join('')).join('') + '<h2>Sources</h2><ol>' + cite.map(s => '<li style="overflow-wrap:anywhere">' + link(s) + '</li>').join('') + '</ol></section>'
}

/* ---------- map (its libraries load only when needed) ---------- */
const coords = { bristol: [-2.5879, 51.4545], cardiff: [-3.1791, 51.4816], aberystwyth: [-4.0829, 52.4153], bath: [-2.359, 51.381], london: [-.128, 51.507], swansea: [-3.94, 51.62], newport: [-2.998, 51.588] }
const script = f => new Promise((ok, no) => { const s = document.createElement('script'); s.src = f; s.onload = ok; s.onerror = no; document.head.append(s) })
let mapLibs = 0 // one shared load, however often the map is opened or resized
async function map() {
  main.innerHTML = '<div id="map"><p style="padding:90px 20px">Loading the map…</p></div>'
  try { if (!window.d3 || mapLibs) await (mapLibs ||= (async () => { for (const f of ['d3.min.js', 'topojson-client.min.js', 'world.js']) await script(f) })()) } catch { mapLibs = 0; return main.innerHTML = '<div class="empty"><p>The map could not load. Check your connection and try again.</p></div>' }
  if (view !== 'map') return
  const groups = new Map(); for (const e of events().filter(e => e.place)) { const n = e.place.trim(), pos = e.lon && e.lat ? [+e.lon, +e.lat] : data.places[n] ? data.places[n].split(',').map(Number) : coords[n.split(',')[0].trim().toLowerCase()]; if (!pos) continue; const key = pos.join(); if (!groups.has(key)) groups.set(key, { n, pos, items: [] }); groups.get(key).items.push(e) }
  $('#map').innerHTML = '<svg></svg>'; const w = innerWidth, h = innerHeight, s = d3.select('#map svg'), g = s.append('g'), proj = d3.geoMercator(), all = [...groups.values()].sort((a, b) => b.items.length - a.items.length)
  let home = all.map(a => a.pos).filter(p => p[0] > -6 && p[0] < 2 && p[1] > 50 && p[1] < 56); if (home.length < 2) home = [...all.map(a => a.pos), [-6, 50], [1, 55]]
  proj.fitExtent([[34, 90], [w - 34, h - 110]], { type: 'MultiPoint', coordinates: home })
  g.append('path').datum(topojson.feature(world, world.objects.countries)).attr('d', d3.geoPath(proj)).attr('fill', '#faf8f1').attr('stroke', '#c7d2ce').attr('vector-effect', 'non-scaling-stroke')
  const node = g.selectAll('.node').data(all.map(a => ({ a, xy: proj(a.pos) }))).join('g').attr('class', 'node').attr('role', 'button').attr('tabindex', 0).attr('aria-label', m => m.a.n + ', ' + m.a.items.length + ' events').on('click', (e, m) => place(m.a)).on('keydown', (e, m) => e.key === 'Enter' && place(m.a))
  node.append('circle').attr('r', 22).attr('fill', '#0000'); node.append('circle').attr('r', m => 10 + Math.min(9, Math.sqrt(m.a.items.length))).attr('fill', '#26362e').attr('stroke', '#fffefa').attr('stroke-width', 1.5)
  node.append('text').attr('text-anchor', 'middle').attr('y', 4.5).attr('font-size', 13).style('fill', '#fff').text(m => m.a.items.length)
  node.append('text').attr('class', 'n').attr('text-anchor', 'middle').attr('y', 35).attr('font-size', 15).attr('stroke', '#fffefa').attr('stroke-width', 4).attr('paint-order', 'stroke').text(m => m.a.n.split(',')[0])
  /* Busiest places first: hide dots that would overlap, then try each label below, above, right and left of its dot. */
  const tidy = z => {
    const dots = [], boxes = []
    for (const m of node.data()) { m.x = m.xy[0] * z; m.y = m.xy[1] * z; m.r = 10 + Math.min(9, Math.sqrt(m.a.items.length)); m.off = dots.some(o => Math.hypot(o.x - m.x, o.y - m.y) < 25); if (!m.off) dots.push(m) }
    for (const m of dots) {
      const half = m.a.n.split(',')[0].length * 3.9 + 3
      m.at = [[0, m.r + 14], [0, -m.r - 12], [m.r + half + 2, 0], [-m.r - half - 2, 0]].find(([dx, dy]) => { const x = m.x + dx, y = m.y + dy; return !dots.some(o => o !== m && Math.abs(o.x - x) < half + o.r && Math.abs(o.y - y) < 9 + o.r) && !boxes.some(o => Math.abs(o.x - x) < half + o.half && Math.abs(o.y - y) < 18) })
      if (m.at) boxes.push({ x: m.x + m.at[0], y: m.y + m.at[1], half })
    }
    node.attr('transform', m => 'translate(' + m.xy + ') scale(' + 1 / z + ')').attr('display', m => m.off ? 'none' : null).select('.n').attr('display', m => m.off || !m.at ? 'none' : null).attr('x', m => m.at?.[0] || 0).attr('y', m => (m.at?.[1] || 0) + 5)
  }
  s.call(d3.zoom().scaleExtent([.1, 400]).on('zoom', e => { g.attr('transform', e.transform); tidy(e.transform.k) })); tidy(1)
}
function place(a) { modal(esc(a.n), a.items.map(e => { const p = get(e.person); return '<button class="row" style="--k:' + colour(p) + '" data-go="p/' + p.id + '"><span>' + esc(p.name) + '<small>' + esc(e.title) + '</small></span><small>' + esc(e.date) + '</small></button>' }).join('')) }

/* ---------- editing ---------- */
function modal(title, html) { dlg.className = ''; dlg.innerHTML = '<div class="in"><div class="bar"><h2>' + title + '</h2>' + btn('×', 'closeModal', '', 'icon close" aria-label="Close') + '</div>' + html + '</div>'; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0 }
const field = (label, f, o, type = 'text') => '<label>' + label + (type === 'area' ? '<textarea name="' + f + '">' + esc(o[f]) + '</textarea>' : '<input name="' + f + '" type="' + type + '"' + (type === 'number' ? ' step="any"' : '') + ' value="' + esc(o[f]) + '"' + (f === 'name' || f === 'title' ? ' required' : '') + '>') + '</label>'
const choose = (f, label, id, not) => '<label>' + label + '<select name="' + f + '">' + (f === 'person' ? '' : '<option value="0">Unknown</option>') + data.people.filter(x => x.id !== not).map(x => '<option value="' + x.id + '"' + (x.id === +id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select></label>'
function form(title, fields, done) { modal(title, '<form>' + fields + '<button class="btn dark">Save</button></form>'); $('form', dlg).onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); for (const f in v) if (typeof v[f] === 'string') v[f] = v[f].trim(); if (!(v.name || v.title)) return alert('Enter a name or title.'); await done(v) } }
const after = async h => { await save(); dlg.close(); view = ''; go(h) }
function editPerson(id = 0, rel = '', other = 0) {
  const o = get(other), p = get(id) || { id: uid(), ...(rel === 'child' ? { [o.sex === 'F' ? 'mother' : 'father']: other } : rel ? { sex: rel === 'mother' ? 'F' : 'M' } : {}) }
  form(id ? 'Edit person' : rel ? 'Add ' + rel : 'Add person', field('Full name', 'name', p) + field('Birth surname', 'maiden', p) + '<label>Sex<select name="sex">' + [['', 'Not recorded'], ['F', 'Female'], ['M', 'Male']].map(([a, b]) => '<option value="' + a + '"' + ((p.sex || '') === a ? ' selected' : '') + '>' + b + '</option>').join('') + '</select></label>' + field('Birth date or year', 'birth', p) + field('Birthplace', 'place', p) + field('Death date or year', 'death', p) + field('Place of death', 'deathPlace', p) + choose('father', 'Father', p.father, id) + choose('mother', 'Mother', p.mother, id) + field('Story', 'story', p, 'area') + field('Confidence', 'confidence', p) + field('Research notes', 'notes', p, 'area') + field('Sources', 'source', p, 'area'), async v => {
    v.father = +v.father; v.mother = +v.mother; const seen = new Set(), todo = [v.father, v.mother], kid = rel === 'father' || rel === 'mother' ? other : 0
    while (todo.length) { const i = todo.pop(); if (!i || seen.has(i)) continue; if (i === id || i === kid) return alert('This would make someone their own ancestor.'); seen.add(i); const a = get(i); if (a) todo.push(a.father, a.mother) }
    if (v.father && v.father === v.mother) return alert('Choose different parents.')
    Object.assign(p, v); if (!id) data.people.push(p); if (kid) get(kid)[rel] = p.id; data.root ||= p.id; await after('p/' + p.id)
  })
}
function editItem(list, id, who) {
  const doc = list === 'docs', x = data[list].find(o => o.id === id) || { id: uid(), person: who }
  form((id ? 'Edit ' : 'Add ') + (doc ? 'record' : 'event'), field('Title', 'title', x) + choose('person', 'Person', x.person) + field('Date or year', 'date', x) + field('Place', 'place', x) + (doc ? '<label>Scan or photo<input id="scan" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"></label>' + field('What it says', 'text', x, 'area') + field('English translation', 'translation', x, 'area') : field('Latitude', 'lat', x, 'number') + field('Longitude', 'lon', x, 'number')) + field('Notes', 'notes', x, 'area') + field('Source', 'source', x, 'area') + (!doc && id ? btn('Remove event', 'removeEvent', id).replace('<button', '<button type="button"') + ' ' : ''), async v => {
    const f = $('#scan')?.files[0]; if (f) { if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) return alert('Choose an image or PDF.'); v.file = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f) }); delete x.src }
    v.person = +v.person; Object.assign(x, v); if (!id) data[list].push(x); await after(doc ? 'd/' + x.id : 'p/' + x.person)
  })
}
async function backup() {
  toast('Preparing your backup…', '', 0); const d = structuredClone(data)
  try { for (const x of d.docs) if (x.src && !x.file) { const b = await (await fetch(await src(x, 0))).blob(); x.file = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b) }); delete x.src } } catch { return toast('Backup stopped because some images could not load. Check your connection.') }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' })); a.download = 'family-tree-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); toast('Backup saved. It includes personal details and documents.')
}
async function restore(file) {
  try {
    const d = JSON.parse(await file.text()); for (const l of [d.people, d.docs, d.events]) for (const x of l) if (!Number.isSafeInteger(x.id) || Object.values(x).some(y => typeof y !== 'string' && !Number.isSafeInteger(y))) throw 0
    if (!d.people.every(p => p.name) || d.people.length && !d.people.some(p => p.id === d.root)) throw 0
    if (confirm('Replace the tree on this device with this backup?')) { data = d; await after('tree') }
  } catch { alert('That file isn’t a Family Tree backup.') }
}
const sample = () => { const n = ['Alex Reed', 'James Reed', 'Ruth Lane', 'Henry Reed', 'Iris Bell', 'Arthur Lane', 'Mary Webb', 'William Reed', 'Ada Field', 'George Bell', 'Alice Wood', 'John Lane', 'Nora West', 'Samuel Webb', 'Rose Hill']; return { ...blank(), root: 1, people: [...n.map((name, i) => ({ name, id: i + 1, sex: i % 2 ? 'M' : 'F', birth: String(1987 - Math.floor(Math.log2(i + 1)) * 30 - i % 3), place: ['Bath', 'Bristol', 'Cardiff'][i % 3], father: i < 7 ? 2 * i + 2 : 0, mother: i < 7 ? 2 * i + 3 : 0, source: 'Fictional example' })), { id: 20, name: 'Clara Reed', sex: 'F', birth: '1929', place: 'Bristol', father: 8, mother: 9 }], docs: [{ id: 51, person: 4, title: 'A letter from Bristol', date: '1952', text: 'Dear Iris,\n\nThe new workshop opens on Monday. I can see the harbour from my bench.\n\nHenry', source: 'Fictional example' }], events: [{ id: 52, person: 4, title: 'A new workshop', date: '1952', place: 'Bristol' }] } }

/* ---------- actions and routing ---------- */
const remove = async (what, f, h) => { if (confirm('Remove this ' + what + '?')) { f(); await after(h) } }
const act = {
  gotIt() { toastBox.hidden = true; try { localStorage.tip = 1 } catch {} }, help() { dlg.close(); go('tree'); treeHelp() },
  menu() { modal('Family Tree', '<p class="soft">' + data.people.length + ' people · ' + data.docs.length + ' records' + (example ? '. This example is fictional.' : edited ? '. Your edits are saved on this device only.' : '') + '</p><div style="display:grid;gap:8px">' + btn('How to read the tree', 'help') + btn('Printable summary', 'summary') + btn('Add a person', 'edit', 0) + btn('Download a backup', 'backup') + (edited && window.latest && !example ? btn('Undo all my edits', 'useLatest') : '') + (hosted?.enc ? btn('Lock on this device', 'lock') : '') + btn(example ? 'Leave the example' : 'Open a fictional example', 'example') + '</div>' + (example ? '' : '<label>Restore a backup<input type="file" accept=".json" id="restore"></label>')); const r = $('#restore'); if (r) r.onchange = () => r.files[0] && restore(r.files[0]) },
  search() { query = ''; line = -1; go('people'); setTimeout(() => $('#q')?.focus(), 60) },
  fit() { selected = 0; go('tree'); draw(1, 1); tree.scrollTo(0, 0) },
  zoomIn() { zoomTo(k * 1.7, undefined, 1) }, zoomOut() { zoomTo(k / 1.7, undefined, 1) },
  cell(id) { reveal(id) }, close() { go('tree') },
  closeDoc() { const d = data.docs.find(x => '#d/' + x.id === location.hash); history.state?.in ? history.back() : go(d ? 'p/' + d.person : 'tree') }, closeModal() { dlg.close() }, turn(id) { history.replaceState(history.state, '', '#d/' + id); record(id) },
  line(id) { line = id; redraw() }, kind(id) { kind = id; redraw() }, print() { window.print() }, summary() { dlg.close(); go('summary') },
  edit(id) { editPerson(id) }, addFather(id) { editPerson(0, 'father', id) }, addMother(id) { editPerson(0, 'mother', id) }, addChild(id) { editPerson(0, 'child', id) },
  newDoc(id) { editItem('docs', 0, id) }, newEvent(id) { editItem('events', 0, id) }, doc(id) { editItem('docs', id) }, event(id) { editItem('events', id) },
  removeDoc(id) { const p = data.docs.find(x => x.id === id).person; remove('record', () => data.docs = data.docs.filter(x => x.id !== id), 'p/' + p) },
  removeEvent(id) { const p = data.events.find(x => x.id === id).person; remove('event', () => data.events = data.events.filter(x => x.id !== id), 'p/' + p) },
  removePerson(id) { remove('person, with their records and events', () => { data.people = data.people.filter(x => x.id !== id); for (const p of data.people) for (const r of ['father', 'mother']) if (p[r] === id) p[r] = 0; for (const l of ['docs', 'events']) data[l] = data[l].filter(x => x.person !== id); if (data.root === id) data.root = data.people[0]?.id || 0 }, 'tree') },
  async home(id) { data.root = id; k = 1; await after('p/' + id) }, backup,
  async useLatest() { if (!confirm('Replace your edits on this device with the published tree?')) return; await idb('readwrite', s => s.delete(store)); location.hash = '#tree'; location.reload() },
  async keepMine() { toastBox.hidden = true; await save() },
  async lock() { await idb('readwrite', s => s.delete('key')); location.reload() },
  async example() { dlg.close(); example = !example; k = 1; if (example) { use(sample()); view = ''; go('tree') } else { location.hash = '#tree'; location.reload() } }
}
const views = { tree: treeView, people, records, timeline, map, summary }
const tabs = [['tree', 'Tree', 'M5 4v5h14V4M12 9v6M6 20v-5h12v5'], ['people', 'People', 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.300M18.500 14.500c2 .8 3 2.700 3 5.500'], ['records', 'Records', 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7'], ['timeline', 'Timeline', 'M7 3v18M7 7h12M7 12h8M7 17h10'], ['map', 'Map', 'M12 21s-7-6-7-11.500a7 7 0 0 1 14 0C19 15 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5']]
const go = h => { if (location.hash === '#' + h) return route(); history.pushState({ in: 1 }, '', '#' + h); route() }
function redraw() { const y = scrollY; views[view](); scrollTo(0, y) }
function show(v) {
  if (v === view) return; scrolls[view] = scrollY; view = v
  $('nav').innerHTML = tabs.map(([id, t, d]) => '<button data-go="' + id + '"' + (id === v ? ' aria-current="page"' : '') + '>' + svg(d) + t + '</button>').join('')
  drawTools(); views[v](); scrollTo(0, scrolls[v] || 0)
}
function route() {
  const [h, id] = location.hash.slice(1).split('/')
  if (h === 'd') { if (!view) show('tree'); return record(+id) }
  if (dlg.open) dlg.close()
  if (h === 'p' && get(id)) {
    const was = selected; show('tree'); selected = +id; person(+id); tree.style.bottom = wide() ? '' : 'var(--peek)'; if (wide() && !was) measure(); if (was !== selected || !tree.scrollLeft) reveal(+id); return
  }
  const had = selected; closeSheet(); show(views[h] ? h : 'tree')
  if (view === 'tree' && had && tree) { tree.style.bottom = ''; const mid = (tree.scrollLeft + tree.clientWidth / 2) / quilt.offsetWidth; measure(); draw(k, 1); tree.scrollLeft = mid * quilt.offsetWidth - tree.clientWidth / 2 }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go],[data-act]'); if (!b) return; if (b.dataset.go) return go(b.dataset.go); const id = b.dataset.id; act[b.dataset.act](id === '' || isNaN(id) ? id : +id) })
dlg.addEventListener('cancel', e => { if (dlg.className === 'view') { e.preventDefault(); act.closeDoc() } })
dlg.addEventListener('click', e => { if (e.target === dlg && dlg.className !== 'view') dlg.close() })
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); act.search() }
  else if (e.key === 'Escape' && !dlg.open && selected) go('tree')
  else if (dlg.open && dlg.className === 'view' && /^Arrow(Left|Right)$/.test(e.key)) $$('.turn button')[e.key === 'ArrowLeft' ? 0 : 1]?.click()
})
addEventListener('hashchange', route)
let sized = innerWidth, later
addEventListener('resize', () => { clearTimeout(later); later = setTimeout(() => { if (view === 'tree' && tree && data.people.length) { if (innerWidth === sized && !wide() && selected) return; sized = innerWidth; measure(); draw(k); if (selected) reveal(selected) } else if (view === 'map') map() }, 150) })
boot().catch(e => { console.error(e); main.innerHTML = '<div class="empty"><h1>The tree could not load</h1><p class="soft">Check your connection and reload the page.</p></div>' })
