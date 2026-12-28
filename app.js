'use strict'
/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
const main = $('main'), sheet = $('aside'), dlg = $('dialog'), tools = $('#tools'), toastBox = $('#toast')
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';')
const year = s => String(s || '').match(/\d{4}/)?.[0] || ''
const uid = () => Math.floor(Math.random() * 1e14) + 1000
const wideQuery = matchMedia('(min-width:860px), (min-width:640px) and (max-height:500px)'), wide = () => wideQuery.matches
const clamp = (a, x, b) => Math.max(a, Math.min(x, b))
const blank = () => ({ people: [], docs: [], events: [], highlights: [], places: {}, root: 0 })
const get = id => byId.get(+id)
const dates = p => { const b = year(p.birth), d = year(p.death); return b && d ? b + '–' + d : b ? 'b. ' + b : d ? 'd. ' + d : '' }
const plain = n => n.replace(/ \(.*?\)/g, '')
const short = n => { const w = plain(n).split(' '); return w.length > 2 ? w[0] + ' ' + w.at(-1) : w.join(' ') }
const first = p => plain(p.name).split(' ')[0]
const link = s => esc(s).replace(/https?:\/\/[^\s]+?(?=[.,;)]?(\s|$))/g, u => { let h = u; try { h = new URL(u.replaceAll('&#38;', '&')).hostname.replace('www.', '') } catch {} return '<a target="_blank" rel="noreferrer" href="' + u + '">' + h + ' ↗</a>' })
const btn = (label, act, id = '', cls = 'btn') => '<button class="' + cls + '" data-act="' + act + '" data-id="' + id + '">' + label + '</button>'
const svg = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'

/* ---------- state ---------- */
let db, data = blank(), byId = new Map(), base = '', example = false, edited = false
let view = '', selected = 0, k = 1, line = -1, kind = '', query = '', scrolls = {}, L, Life = new Map()
/* People open on the timeline ('t') or in the tree ('p'), whichever was used last. */
let stay = 't'
const homeView = () => data.people.length && stay === 't' ? 'timeline' : 'tree'
const store = window.seed ? 'mills' : 'archive'

/* ---------- loading, passphrase and storage ---------- */
let hosted = null, cryptoKey = null
/* A family link ends in #open/<passphrase>. Browsers never send that part to the server; it is removed from the address at once. */
const invite = location.hash.startsWith('#open/') ? decodeURIComponent(location.hash.slice(6)) : ''
if (invite) history.replaceState(null, '', '#timeline')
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
  if (!location.hash) history.replaceState(null, '', '#' + homeView())
  route()
  if (saved && latest && mine.base !== base) toast('A newer version of this tree is available. You have your own edits on this device.', btn('Use the new version', 'useLatest') + btn('Keep my edits', 'keepMine'), 0)
  else if (data.people.length && !selected && !tour) try { if (view === 'tree' && !localStorage.tip) treeHelp(); else if (view === 'timeline' && !localStorage.tipTime) timeHelp() } catch {}
  window.latest = latest
}
function use(d) { data = d; data.places ||= {}; data.highlights ||= []; byId = new Map(data.people.map(p => [p.id, p])); L = layout(); Life = lives() }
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
  for (const cell of cells) if (cell.g) for (const o of wedTo(cell.p)) add(o, cell, 'partner') // an ancestor's other husband or wife
  while (todo.length) {
    const p = todo.shift(), w = where.get(p.id)
    for (const o of wedTo(p)) add(o, w.cell, 'partner', w.n)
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
  const w = L.where.get(p.id), root = get(data.root); if (!w) return inLaw(p)
  const g = w.cell.g, of = root.name.split(' ')[0] + '’s ', f = p.sex === 'F', m = p.sex === 'M', pick = (a, b, c) => f ? a : m ? b : c
  if (p === root) return 'The home person'
  if (w.kind === 'direct') { const r = w.cell.child.p.mother === p.id ? 'mother' : 'father'; return of + (g > 1 ? greats(g - 2) + 'grand' : '') + r }
  if (w.kind === 'sib') return of + (g === 0 ? pick('sister', 'brother', 'brother or sister') : greats(g - 1) + pick('aunt', 'uncle', 'aunt or uncle'))
  if (w.kind === 'cousin') { const r = g + 1 - w.n; return g === 0 && w.n === 1 && L.where.get((get(p.father) || get(p.mother)).id)?.cell.g === 0 ? of + pick('niece', 'nephew', 'niece or nephew') : of + 'cousin' + (r > 0 ? ', ' + (['', 'once', 'twice'][r] || r + ' times') + ' removed' : '') }
  if (w.kind === 'desc') return of + (w.n > 1 ? greats(w.n - 2) + 'grand' : '') + pick('daughter', 'son', 'child')
  return 'Married into the family'
}
/* Someone related only through a marriage is named from the nearest person who is in the family. */
function inLaw(p) {
  const pick = (a, b, c) => p.sex === 'F' ? a : p.sex === 'M' ? b : c, kin = x => x && L.where.has(x.id), has = x => kin(x) || x && matesOf(x).some(kin), of = x => first(x) + '’s '
  const mate = matesOf(p).find(kin); if (mate) return of(mate) + (wedding(p, mate) ? pick('wife', 'husband', 'partner') : 'partner')
  const kid = kidsOf(p.id).find(has); if (kid) return of(kid) + pick('mother', 'father', 'parent')
  const sib = sibsOf(p).find(has); if (sib) return of(sib) + pick('sister', 'brother', 'brother or sister')
  const grand = kidsOf(p.id).flatMap(x => kidsOf(x.id)).find(has); if (grand) return of(grand) + pick('grandmother', 'grandfather', 'grandparent')
  const niece = sibsOf(p).flatMap(x => kidsOf(x.id)).find(has); if (niece) return of(niece) + pick('aunt', 'uncle', 'aunt or uncle')
  const aunt = [get(p.father), get(p.mother)].flatMap(x => x ? sibsOf(x) : []).find(has); return aunt ? of(aunt) + pick('niece', 'nephew', 'niece or nephew') : ''
}
const maybe = p => /probable|possible/i.test(p.confidence || '')

/* ---------- the tree ----------
   Two scenes drawn by the same code. "Whole": the home person and every ancestor. "Family": one person with
   grandparents, parents, aunts and uncles, brothers and sisters, partners and all descendants.
   Depth (d) counts generations back; across (a) is the position within a generation. */
let tree, canvas, wires, cards = new Map(), scene, geo = {}, upright = (() => { try { return !!localStorage.upright } catch {} })(), last = 0
const kidsOf = id => data.people.filter(x => x.father === id || x.mother === id)
/* A husband or wife is known either from a shared child or, for couples with no children recorded, from a partner link. */
const wedTo = p => data.people.filter(x => x.partner === p.id || p.partner && x.id === p.partner)
const matesOf = p => [...new Set([...kidsOf(p.id).flatMap(x => [x.father, x.mother]).map(get), ...wedTo(p)])].filter(x => x && x !== p)
const byBirth = (a, b) => (year(a.birth) || 9999) - (year(b.birth) || 9999)
const sibsOf = p => data.people.filter(x => x !== p && (p.father && x.father === p.father || p.mother && x.mother === p.mother)).sort(byBirth)

/* Blocks are packed as closely as they can be without two people in one generation touching. */
function block(people, d, main) { const nodes = people.map((p, i) => ({ p, d, a: i, rel: p !== main })); return { nodes, at: nodes.find(n => n.p === main)?.a || 0 } }
const shift = (b, by) => { b.nodes.forEach(n => n.a += by); b.at += by; return b }
function pack(blocks) {
  const out = []
  for (const b of blocks) {
    let by = -Infinity
    for (const n of b.nodes) for (const m of out) if (m.d === n.d) by = Math.max(by, m.a - n.a + 1.12)
    if (by > -Infinity) shift(b, by); else if (out.length) shift(b, blocks[0].at - b.at + 1.12)
    out.push(...b.nodes)
  }
  return { nodes: out, at: (blocks[0].at + blocks.at(-1).at) / 2 }
}
function above(p, d, levels, seen, extra, side = 0) {
  if (seen.has(p.id)) return null; seen.add(p.id)
  const sibs = d <= extra && side ? sibsOf(p).filter(s => !seen.has(s.id)) : []; sibs.forEach(s => seen.add(s.id))
  const own = block(side < 0 ? [...sibs, p] : [p, ...sibs], d, p)
  const ups = levels > 0 ? [get(p.father), get(p.mother)].map((x, i, all) => x && above(x, d + 1, levels - 1, seen, extra, all[0] && all[1] ? (i ? 1 : -1) : 1)).filter(Boolean) : []
  if (!ups.length) return own
  const top = pack(ups); shift(own, top.at - (sibs.length ? (own.nodes[0].a + own.nodes.at(-1).a) / 2 : own.at)); return { nodes: [...own.nodes, ...top.nodes], at: own.at }
}
function below(p, d, seen) {
  if (seen.has(p.id)) return null; seen.add(p.id)
  const mates = matesOf(p).filter(m => !seen.has(m.id)); mates.forEach(m => seen.add(m.id))
  const own = block([p, ...mates], d, p); own.nodes.forEach(n => n.rel = n.p !== p)
  const kids = kidsOf(p.id).sort(byBirth).map(k => below(k, d - 1, seen)).filter(Boolean)
  if (kids.length) { const b = pack(kids); shift(b, mates.length / 2 - b.at); own.nodes.push(...b.nodes) }
  return own
}
function compose(id) {
  const p = get(id) || get(data.root), seen = new Set(); let nodes
  if (!id) { const own = above(p, 0, 99, seen, -1), kids = kidsOf(p.id).sort(byBirth).map(c => below(c, -1, seen)).filter(Boolean); nodes = own.nodes; if (kids.length) { const b = pack(kids); shift(b, own.at - b.at); nodes.push(...b.nodes) } }
  else {
    const levels = wide() && innerHeight > 600 ? 3 : 2, mates = matesOf(p), sibs = sibsOf(p), row = [...sibs, p, ...mates.filter(m => !sibs.includes(m))] // the partner sits last, clear of the brothers and sisters
    row.forEach(x => seen.add(x.id))
    const own = block(row, 0, p), ups = [get(p.father), get(p.mother)].map((x, i, all) => x && above(x, 1, levels - 1, seen, 1, all[0] && all[1] ? (i ? 1 : -1) : 1)).filter(Boolean)
    if (ups.length) { const top = pack(ups); shift(top, sibs.length / 2 - top.at); own.nodes.push(...top.nodes) }
    const kids = kidsOf(p.id).sort(byBirth).map(k => below(k, -1, seen)).filter(Boolean)
    if (kids.length) { const b = pack(kids); shift(b, own.at + mates.length / 2 - b.at); own.nodes.push(...b.nodes) }
    nodes = own.nodes
  }
  const lo = Math.min(...nodes.map(n => n.a)), d0 = Math.min(...nodes.map(n => n.d)); nodes.forEach(n => { n.a -= lo; n.d -= d0 })
  const cols = new Map(); for (const n of nodes) cols.set(n.d, [...(cols.get(n.d) || []), n])
  for (const c of cols.values()) { c.sort((x, y) => x.a - y.a); c.forEach((n, i) => n.room = Math.min(3, i ? n.a - c[i - 1].a : 3, i < c.length - 1 ? c[i + 1].a - n.a : 3)) }
  const span = Math.max(...nodes.map(n => n.a)) + 1; nodes.forEach(n => n.room = Math.min(n.room, 2 * n.a + 1, 2 * (span - n.a) - 1))
  const at = new Map(nodes.map(n => [n.p.id, n])), fams = new Map()
  for (const n of nodes) {
    const ps = [at.get(n.p.father), at.get(n.p.mother)].filter(x => x && x.d === n.d + 1); if (!ps.length) continue
    const key = n.p.father + '|' + n.p.mother; if (!fams.has(key)) fams.set(key, { ps, ks: [] }); fams.get(key).ks.push(n)
  }
  const heads = Array.from({ length: Math.max(...nodes.map(n => n.d)) + 1 }, (_, i) => {
    const g = i + d0; return { '-1': 'Children', '-2': 'Grandchildren', 0: '', 1: 'Parents', 2: 'Grandparents', 3: 'Great-grandparents' }[g] ?? (g > 0 ? g - 2 + '× great-grandparents' : (g < -3 ? -g - 2 + '× great' : 'Great') + '-grandchildren')
  })
  const pairs = []; for (const n of nodes) for (const o of wedTo(n.p)) { const m = at.get(o.id); if (m && m.d === n.d && n.a < m.a) pairs.push([n, m]) }
  return { id, nodes, at, fams: [...fams.values()], pairs, heads, d0, deep: heads.length, span }
}
/* The line of descent from the home person to someone, one parent at a time. */
function trail(id) {
  const w = L.where.get(id); if (!w) return []; const out = []
  if (w.kind === 'direct') for (let c = w.cell; c; c = c.child) out.unshift(c.p)
  else if (w.kind === 'sib' && w.cell.up.length) for (let c = w.cell.up.find(u => u.p.id === get(id).father || u.p.id === get(id).mother) || w.cell.up[0]; c; c = c.child) out.unshift(c.p)
  else for (let c = w.cell; c; c = c.child) out.unshift(c.p)
  if (w.kind !== 'direct') out.push(get(id)); return out
}
function treeView() {
  if (!data.people.length) { main.innerHTML = '<div class="empty"><h1>Start your family tree</h1><p class="soft">Add yourself, then follow each branch back in time.</p>' + btn('Add yourself', 'edit', 0, 'btn dark') + btn('Explore an example', 'example') + '</div>'; return }
  main.innerHTML = '<div id="trail" hidden></div><div id="tree"><div id="canvas"><svg id="wires" aria-hidden="true"></svg></div></div>'
  tree = $('#tree'); canvas = $('#canvas'); wires = $('#wires'); cards.clear(); gestures(); stage(selected)
}
/* Choose a scene, size it for this screen, and glide everyone to their new place. */
function stage(id, glide) {
  const was = glide ? new Map([...cards].map(([i, e]) => [i, e.getBoundingClientRect()])) : null
  if (id) last = id
  scene = compose(id); k = 1; $('#trail').hidden = !id
  if (id) $('#trail').innerHTML = trail(id).map((p, i, all) => '<button data-go="p/' + p.id + '"' + (p.id === id ? ' aria-current="true"' : '') + ' style="--k:' + colour(p) + '">' + esc(i === all.length - 1 || !i ? plain(p.name) : wide() ? short(p.name) : plain(p.name).split(' ')[0]) + '</button>').join('<i>›</i>')
  tree.style.bottom = id && !wide() ? 'var(--peek)' : ''; tree.style.top = id ? 'calc(var(--head) + env(safe-area-inset-top,0px) + 40px)' : ''
  measure(); draw(1); $('#trail').scrollLeft = 9999
  const n = scene.at.get(id)
  if (n) tree.scrollTo({ left: n.x + n.w / 2 - tree.clientWidth / 2, top: n.y + n.h / 2 - tree.clientHeight / 2, behavior: 'instant' }); else { const h = scene.at.get(data.root); tree.scrollTo({ left: upright ? h.x + h.w / 2 - tree.clientWidth / 2 : 0, top: upright ? geo.ch : h.y + h.h / 2 - tree.clientHeight / 2, behavior: 'instant' }) }
  /* keep brothers and sisters in view too, as long as this person stays visible */
  if (n && !upright) { const col = scene.nodes.filter(m => m.d === n.d), mid = (Math.min(...col.map(m => m.y)) + Math.max(...col.map(m => m.y + m.h))) / 2, h = tree.clientHeight; tree.scrollTop = clamp(n.y + n.h + (n.rel || !matesOf(n.p).length ? 14 : 66) - h, mid - h / 2, n.y - 40) }
  if (n && geo.cw > tree.clientWidth) { const ds = scene.nodes.filter(m => m.d >= n.d - 1 && m.d <= n.d + 1), l = Math.min(...ds.map(m => m.x)); if (!upright) tree.scrollLeft = l - 8 }
  if (!was || matchMedia('(prefers-reduced-motion:reduce)').matches) return
  const ease = { duration: 480, easing: 'cubic-bezier(.3,.7,.2,1)' }
  for (const [i, e] of cards) {
    const a = was.get(i), b = e.getBoundingClientRect()
    if (a) e.animate([{ transformOrigin: '0 0', transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px) scale(' + a.width / b.width + ',' + a.height / b.height + ')' }, { transformOrigin: '0 0', transform: 'none' }], ease)
    else e.animate([{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }], ease)
  }
  wires.animate([{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], ease)
}
function measure() {
  const w = tree.clientWidth, h = tree.clientHeight - 26, D = upright ? h : w, A = upright ? w : h, s = scene
  if (!s.id) { geo.d = (D - 8) / s.deep; geo.a = Math.max(upright ? 46 : 17, (A - 6) / s.span); return }
  const fit = (D - 10) / Math.min(s.deep, wide() ? 5 : 4)
  geo.d = upright ? clamp(96, fit, 150) : clamp(92, fit, 200); geo.a = upright ? clamp(96, A / s.span, 130) : clamp(46, A / s.span, 62)
}
const wrap2 = n => { const w = n.split(' '); let best = [n], m = 99; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), l = Math.max(a.length, b.length); if (l < m) { m = l; best = [a, b] } } return best }
function text(p, w, h) {
  let best = { score: -1 }; const d = dates(p)
  for (const [n, full] of [[plain(p.name), 7], [short(p.name), 0]]) for (const lines of [[n], wrap2(n)]) for (const dt of d ? [d, ''] : ['']) {
    const s = Math.min(16, (w - 7) / (Math.max(...lines.map(l => l.length)) * .53), (h - 3) / (lines.length * 1.13 + (dt ? .95 : 0)), dt ? (w - 6) / (dt.length * .47) : 99); if (dt && (dt.length * .57 * Math.max(s * .78, 8.5) > w - 2 || lines.length * s * 1.13 + Math.max(s * .78, 8.5) * 1.2 > h)) continue
    const score = Math.min(s, 13) * 10 + Math.max(0, s - 13) + full + (dt ? 12 : 0)
    if (score > best.score) best = { score, s, lines, dt }
  }
  return { s: best.s, html: '<span>' + best.lines.map(esc).join('<br>') + (best.dt ? '<em>' + best.dt + '</em>' : '') + '</span>' }
}
function draw(nk) {
  k = nk; const s = scene, gd = geo.d * k, ga = geo.a * k, gap = clamp(9, gd * .17, 34), D = Math.min(gd - gap, upright ? 62 : 176), head = 24
  const vw = tree.clientWidth, vh = tree.clientHeight, W = (upright ? s.span * ga : s.deep * gd) + 8, H = (upright ? s.deep * gd : s.span * ga) + head + 6
  geo.cw = Math.max(vw, W); geo.ch = Math.max(vh, H); const ox = Math.max(4, (vw - W) / 2 + 4), oy = Math.max(0, (vh - H) / 2) + head
  canvas.style.cssText = 'width:' + geo.cw + 'px;height:' + geo.ch + 'px'
  const line = new Set(trail(s.id || last).map(p => p.id)), used = new Set()
  for (const n of s.nodes) {
    const A = upright ? Math.min(ga * n.room - 6, 150) : Math.min(ga * n.room - (ga < 30 ? 3 : 6), 54), d = n.d * gd + (gd - D) / 2, a = (n.a + .5) * ga - A / 2
    Object.assign(n, upright ? { x: ox + a, y: oy + (s.deep * gd - d - D), w: A, h: D } : { x: ox + d, y: oy + a, w: D, h: A })
    used.add(n.p.id); let e = cards.get(n.p.id); if (!e) { e = document.createElement('button'); cards.set(n.p.id, e); canvas.append(e); e.dataset.go = 'p/' + n.p.id }
    const t = text(n.p, n.w, n.h), c = lineOf(n.p)
    e.className = 't' + (s.id && n.rel ? ' rel' : '') + (maybe(n.p) ? ' maybe' : '') + (n.p.id === s.id ? ' me' : '') + (n.p.id === data.root ? ' root' : '') + (t.s < 11 ? ' tiny' : '')
    e.style.cssText = '--k:' + (c < 0 ? 'var(--paper)' : 'var(--c' + c + ')') + ';left:' + n.x + 'px;top:' + n.y + 'px;width:' + n.w + 'px;height:' + n.h + 'px;font-size:' + t.s + 'px'
    const html = t.html; if (e._h !== html) e.innerHTML = e._h = html
    e.setAttribute('aria-label', n.p.name + (dates(n.p) ? ', ' + dates(n.p) : '') + ', ' + relation(n.p))
  }
  for (const [i, e] of cards) if (!used.has(i)) { e.remove(); cards.delete(i) }
  /* wires: every child and parent of a family meets on one shared rail between the two generations */
  const pt = (d, a) => upright ? a.toFixed(1) + ' ' + d.toFixed(1) : d.toFixed(1) + ' ' + a.toFixed(1), dir = upright ? -1 : 1
  const mid = n => upright ? n.x + n.w / 2 : n.y + n.h / 2, far = n => upright ? n.y : n.x + n.w, near = n => upright ? n.y + n.h : n.x
  const arm = (d, a, rail, j) => { const r = Math.min(6, Math.abs(a - j), Math.abs(rail - d)), sd = Math.sign(rail - d), sa = Math.sign(j - a); return 'M' + pt(d, a) + 'L' + pt(rail - sd * r, a) + 'Q' + pt(rail, a) + ' ' + pt(rail, a + sa * r) + 'L' + pt(rail, j) }
  let plainW = '', lit = '', dots = '', bars = ''; const rails = new Map()
  /* couples standing side by side are joined by a short bar */
  const bar = (one, two) => { const [x, y] = [one, two].sort((a, b) => a.a - b.a), D0 = (far(x) + near(x)) / 2; if (y.a - x.a < 1.2) bars += 'M' + pt(D0, upright ? x.x + x.w : x.y + x.h) + 'L' + pt(D0, upright ? y.x : y.y) }
  for (const f of s.fams) {
    const same = s.fams.filter(o => o !== f && o.ps.some(p => f.ps.includes(p)) || o === f), i = same.indexOf(f) - (same.length - 1) / 2
    const rail = (Math.max(...f.ks.map(n => far(n) * dir)) + Math.min(...f.ps.map(n => near(n) * dir))) / 2 * dir + i * 5, ys = f.ps.map(mid), ks = f.ks.map(mid), j = f.ks.length === 1 ? ks[0] : ys.reduce((a, b) => a + b, 0) / ys.length
    for (const n of f.ks) plainW += arm(far(n), mid(n), rail, j)
    for (const n of f.ps) plainW += arm(near(n), mid(n), rail, j)
    const c = f.ks.find(n => line.has(n.p.id)), p = f.ps.find(n => line.has(n.p.id)); if (c && p) { const m = (mid(c) + mid(p)) / 2; lit += arm(far(c), mid(c), rail, m) + arm(near(p), mid(p), rail, m) }
    if (f.ps.length === 2) bar(f.ps[0], f.ps[1])
  }
  for (const [x, y] of s.pairs) bar(x, y)
  if (s.id) for (const n of s.nodes) {
    const more = (d, sgn) => { plainW += 'M' + pt(d, mid(n)) + 'L' + pt(d + sgn * dir * 6, mid(n)); const [x, y] = pt(d + sgn * dir * 8, mid(n)).split(' '); dots += '<circle cx="' + x + '" cy="' + y + '" r="2.5"/>' }
    if (!(n.rel && n.d + s.d0 <= 0) && (get(n.p.father) || get(n.p.mother)) && !s.at.has(n.p.father) && !s.at.has(n.p.mother)) more(far(n), 1)
    if (n.p.id !== s.id && kidsOf(n.p.id).some(c => !s.at.has(c.id)) && !kidsOf(n.p.id).some(c => s.at.has(c.id))) more(near(n), -1)
  }
  wires.setAttribute('width', geo.cw); wires.setAttribute('height', geo.ch); wires.innerHTML = '<path d="' + plainW + '"/><path class="lit" d="' + lit + '"/><path class="bar" d="' + bars + '"/>' + dots
  let hd = $('.heads', canvas); if (!hd) { hd = document.createElement('div'); hd.className = 'heads'; canvas.prepend(hd) }
  hd.hidden = upright; hd.innerHTML = s.heads.map((t, i) => { const small = t.replace(/^Great-grand.*/, '1× great').replace(/-grand(parents|children)$/, '').replace('Grandparents', gd < 80 ? 'Grand' : 'Grandparents'); return '<span style="left:' + (ox + i * gd) + 'px;width:' + gd + 'px">' + (gd < 125 ? small : t) + '</span>' }).join('')
  drawTools()
}
const treeHelp = () => toast('Follow the lines back in time from parent to parent. Tap anyone to zoom in to their own family, then tap from person to person. Striped cards are not yet proved.', btn('Got it', 'gotIt'), 0)
function drawTools() { const zoomed = view === 'tree' && (k > 1.05 || selected) || view === 'timeline' && (selected || riverZoomed()); $('.brand').hidden = zoomed; $('.fit').hidden = !zoomed
  const now = (view === 'tree' || view === 'timeline') && data.people.length; if (drawTools.was === now) return; drawTools.was = now
  tools.innerHTML = (now ? btn('−', 'zoomOut', '', 'icon" aria-label="Zoom out') + btn('+', 'zoomIn', '', 'icon" aria-label="Zoom in') : '') + btn('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>', 'search', '', 'icon" aria-label="Search people') }
/* Zoom about a point. Zooming out past a person's family returns to the whole tree. */
const maxK = () => Math.max(1.5, 200 / geo.d, 62 / geo.a), minK = () => scene.id ? .55 : 1
function zoomTo(nk, ax = tree.clientWidth / 2, ay = tree.clientHeight / 2) {
  if (scene.id && nk < minK() * .92) return act.fit()
  nk = clamp(minK(), nk, maxK()); if (nk === k) return
  const fx = (tree.scrollLeft + ax) / geo.cw, fy = (tree.scrollTop + ay) / geo.ch; draw(nk); tree.scrollTo({ left: fx * geo.cw - ax, top: fy * geo.ch - ay, behavior: 'instant' })
}
function gestures() {
  let pinch = 0, drag = null, raf
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), box = () => tree.getBoundingClientRect()
  tree.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { d: dist(e.touches), k } }, { passive: true })
  tree.addEventListener('touchmove', e => { if (e.touches.length !== 2 || !pinch) return; e.preventDefault(); const t = e.touches, d = dist(t), b = box(), x = (t[0].clientX + t[1].clientX) / 2 - b.left, y = (t[0].clientY + t[1].clientY) / 2 - b.top; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!pinch) return; const s = scene; zoomTo(pinch.k * d / pinch.d, x, y); if (s !== scene) pinch = 0 }) }, { passive: false })
  tree.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = 0 })
  tree.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const b = box(); zoomTo(k * Math.exp(-e.deltaY * .006), e.clientX - b.left, e.clientY - b.top) }, { passive: false })
  tree.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, y: e.clientY, l: tree.scrollLeft, t: tree.scrollTop, m: 0 } })
  tree.addEventListener('pointermove', e => { if (!drag || !e.buttons) return drag = null; const x = e.clientX - drag.x, y = e.clientY - drag.y; if (Math.hypot(x, y) > 5) drag.m = 1; if (drag.m) { tree.scrollLeft = drag.l - x; tree.scrollTop = drag.t - y } })
  tree.addEventListener('click', e => { if (drag?.m) { e.stopPropagation(); e.preventDefault() } drag = null }, true)
}
document.addEventListener('gesturestart', e => e.preventDefault())

/* ---------- lives: when each person lived, and their story in words ---------- */
const NOW = new Date().getFullYear() + new Date().getMonth() / 12
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const core = s => String(s || '').replace(/\s*\(.*?\)/g, '').trim(), aside = s => /\((.*?)\)/.exec(s || '')?.[1] || ''
const exact = s => /^\d{1,2} [A-Z][a-z]+ \d{4}$/.test(core(s))
/* A number that sorts any of the date styles in the tree: "12 December 1901", "July-September 1885 (registered)", "about 1850". */
function stamp(s) {
  const y = +year(s), t = core(s); if (!y) return 0
  const m = MONTHS.findIndex(n => t.includes(n.slice(0, 3))), d = +(/\b(\d{1,2}) [A-Z]/.exec(t)?.[1] || 0)
  return y + Math.max(0, m) / 12 + d / 372
}
/* "on 9 September 1873", "in April 1958", "in about 1850", "between July and September 1885" */
function whenText(s) {
  const t = core(s), q = /^([A-Z][a-z]+)(?:-| to )([A-Z][a-z]+) (\d{4})$/.exec(t)
  return q ? 'between ' + q[1] + ' and ' + q[2] + ' ' + q[3] : /^\d{1,2} /.test(t) ? 'on ' + t : 'in ' + t.replace(/(\d{4})-(\d{4})/, '$1–$2')
}
/* Birth years that are not recorded are guessed from the nearest relatives, so everyone has a place in time.
   A life runs to the death if known, to today for the living, and otherwise fades out after the last record. */
function lives() {
  const m = new Map(data.people.map(p => [p.id, { p, b: stamp(p.birth), d: stamp(p.death), marks: [] }])), of = l => l.map(x => x && m.get(x.id)?.b).filter(Boolean)
  for (let pass = 0; pass < 8; pass++) for (const v of m.values()) if (!v.b) {
    const p = v.p, mates = of(matesOf(p)), kids = of(kidsOf(p.id)), ups = of([get(p.father), get(p.mother)]), sibs = of(sibsOf(p))
    const wed = Math.min(...data.events.filter(e => e.person === p.id && /marriage/i.test(e.title)).map(e => +year(e.date) || 9999))
    let g = mates.length ? mates[0] + (p.sex === 'F' ? 2 : -2) : sibs.length ? sibs.reduce((a, b) => a + b, 0) / sibs.length : wed < 9999 ? wed - 25 : ups.length ? Math.max(...ups) + 28 : v.d ? v.d - 60 : 0
    if (kids.length) g = Math.min(g || 9999, Math.min(...kids) - (g ? 17 : 28))
    if (g && ups.length) g = Math.max(g, Math.max(...ups) + 15)
    if (g) { v.b = Math.round(g); v.est = 1 }
  }
  const rootB = m.get(data.root)?.b || NOW - 40
  for (const v of m.values()) {
    const p = v.p; if (!v.b) { v.b = rootB - 30 * (L.where.get(p.id)?.cell.g || 0); v.est = 1 }
    for (const x of [...data.docs, ...data.events]) if (x.person === p.id && stamp(x.date) >= v.b && stamp(x.date) <= v.b + 104) v.marks.push(stamp(x.date))
    v.known = Math.max(v.b, v.d, ...v.marks.filter(t => !v.d || t <= v.d), ...kidsOf(p.id).map(k => m.get(k.id).b).filter(t => t < v.b + 70))
    v.living = !v.d && !p.deathPlace && v.b > NOW - 100
    v.end = v.d || (v.living ? NOW : Math.min(NOW, Math.max(v.known + 4, v.b + 68))); v.fade = !v.d && !v.living
  }
  return m
}
const pron = p => p.sex === 'F' ? ['She', 'her', 'her'] : p.sex === 'M' ? ['He', 'his', 'him'] : [first(p), first(p) + '’s', first(p)]
const numWord = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] ?? String(n)
const nth = n => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'][n] || n + 'th'
const birthName = x => x.maiden ? [...plain(x.name).split(' ').slice(0, -1), x.maiden].join(' ') : plain(x.name)
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1)
/* Age on a date. It is exact only when both dates are full ones; a guessed birth year gives no age at all. */
function ageAt(p, s) {
  const v = Life.get(p.id), t = stamp(s); if (!v || v.est || !p.birth || !t || t < v.b) return null
  const both = exact(p.birth) && exact(s); return { n: Math.floor(t - v.b + 1e-6), about: !both }
}
const aged = a => !a ? '' : a.n < 1 ? ', before ' + 'a first birthday' : ', aged ' + (a.about ? 'about ' : '') + a.n
const wedding = (p, m) => data.events.filter(e => /marriage/i.test(e.title) && (e.person === p.id && e.title.includes(first(m)) || e.person === m.id && e.title.includes(first(p)))).sort((a, b) => stamp(a.date) - stamp(b.date))[0]
function bornLine(p) {
  const F = get(p.father), M = get(p.mother), v = Life.get(p.id), sibs = F || M ? data.people.filter(x => x.father === p.father && x.mother === p.mother).sort((a, b) => Life.get(a.id).b - Life.get(b.id).b) : [p]
  const sure = sibs.every(x => !Life.get(x.id).est) && sibs.filter(x => Math.floor(Life.get(x.id).b) === Math.floor(v.b)).length === 1, known = v.b < 1920 ? 'known ' : ''
  const kin = !(F || M) ? '' : (sibs.length > 1 ? (sure ? 'the ' + nth(sibs.indexOf(p) + 1) : 'one') + ' of ' + numWord(sibs.length) + ' ' + known + 'children' : p.sex === 'F' ? 'daughter' : p.sex === 'M' ? 'son' : 'child') + ' of ' + [F && plain(F.name), M && birthName(M)].filter(Boolean).join(' and ')
  const born = p.birth || p.place ? (aside(p.birth) === 'baptised' ? ' was baptised' : ' was born') + (p.birth ? ' ' + whenText(p.birth) : '') + (p.place ? ' in ' + p.place : '') : ''
  if (!born && !kin) return ''
  let s = first(p) + (born ? born + (kin ? ', ' + kin : '') : ' was ' + kin.replace(/^(son|daughter|child)/, 'a $1')) + '.'
  for (const [x, who] of [[M, 'mother'], [F, 'father']]) { const a = x && !v.est && stamp(x.death) && stamp(x.death) - v.b; if (a && a >= 0 && a < 16 && (!v.d || stamp(x.death) <= v.d)) s += ' ' + pron(p)[0] + ' was ' + (a < 1.5 ? 'a baby' : 'about ' + numWord(Math.floor(a))) + ' when ' + pron(p)[1] + ' ' + who + ' died.' }
  return s
}
function familyLines(p) {
  const [He] = pron(p), v = Life.get(p.id), out = [], kids = kidsOf(p.id).sort((a, b) => Life.get(a.id).b - Life.get(b.id).b), with_ = m => kids.filter(k => k.father === m.id || k.mother === m.id)
  const known = v.b < 1900 ? 'known ' : '', have = m => v.living && Life.get(m.id).living ? 'have' : 'had'   // old families are rarely complete, so say so
  const say = ks => ks.length === 1 ? 'one ' + known + (ks[0].sex === 'F' ? 'daughter' : ks[0].sex === 'M' ? 'son' : 'child') + ', ' + first(ks[0]) + (year(ks[0].birth) ? ' (' + year(ks[0].birth) + ')' : '')
    : numWord(ks.length) + ' ' + known + 'children' + (ks.length > 8 ? (year(ks[0].birth) && year(ks.at(-1).birth) ? ' between ' + year(ks[0].birth) + ' and ' + year(ks.at(-1).birth) : '') : ': ' + list(ks.map(k => first(k) + (year(k.birth) ? ' (' + year(k.birth) + ')' : ''))))
  const fams = matesOf(p).map(m => ({ m, ks: with_(m), e: wedding(p, m) })).sort((a, b) => (stamp(a.e?.date) || Life.get(a.ks[0]?.id)?.b || 9999) - (stamp(b.e?.date) || Life.get(b.ks[0]?.id)?.b || 9999))
  for (const { m, ks, e } of fams) {
    if (e) out.push(He + ' married ' + birthName(m) + ' ' + whenText(e.date) + (e.place ? ' in ' + e.place : '') + (v.living ? '' : aged(ageAt(p, e.date))) + '.' + (ks.length ? ' They ' + have(m) + ' ' + say(ks) + '.' : ''))
    else if (ks.length) out.push(He + ' and ' + birthName(m) + ' ' + have(m) + ' ' + say(ks) + '.')
  }
  const alone = kids.filter(k => !get(k.father === p.id ? k.mother : k.father)); if (alone.length) out.push(He + ' had ' + say(alone) + '.')
  return out
}
function diedLine(p) {
  if (!p.death && !p.deathPlace) return ''
  const [He, his] = pron(p), n = aside(p.death), where = p.deathPlace ? ' in ' + p.deathPlace : '', a = aged(ageAt(p, p.death)).replace('a first', his + ' first'), bur = /^buried (.+)/.exec(n)
  if (!p.death) return He + ' died' + where + '.'
  if (n === 'registered') return (p.sex ? his[0].toUpperCase() + his.slice(1) : his) + ' death was registered ' + whenText(p.death) + where + a + '.'
  if (n === 'buried') return He + ' was buried ' + whenText(p.death) + where + a + '.'
  return He + ' died ' + whenText(p.death) + where + a + (bur ? (a ? ',' : '') + ' and was buried on ' + bur[1] : '') + '.'
}
/* A life in a few paragraphs: where they came from, the story the records tell, then marriage, children and death. */
const biography = p => [bornLine(p), p.story, [...familyLines(p), diedLine(p)].join(' ')].filter(Boolean)
const paras = t => String(t || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean)

/* What was happening in the country during a life. The first number is the year; a 1 marks the events no life should miss. */
const ERA = [[1746, 'Battle of Culloden'], [1775, 'American War of Independence begins'], [1789, 'French Revolution begins'], [1801, 'First census of England and Wales'], [1805, 'Battle of Trafalgar'], [1815, 'Battle of Waterloo', 1], [1830, 'First railway between two cities opens'], [1837, 'Victoria becomes queen, and every birth, marriage and death is registered from now on', 1], [1841, 'First census to name everyone'], [1851, 'The Great Exhibition'], [1870, 'Education Act: a school place for every child'], [1901, 'Queen Victoria dies'], [1914, 'First World War begins', 1], [1918, 'First World War ends. The first women get the vote', 1], [1926, 'The General Strike'], [1939, 'Second World War begins', 1], [1945, 'Second World War ends', 1], [1948, 'The NHS begins'], [1953, 'Coronation of Elizabeth II'], [1969, 'First Moon landing']]
/* Everything dated in one life, in order: their own events and records, the family around them, and the wider world. */
function chronicle(p) {
  const v = Life.get(p.id), id = p.id, rows = [], [, his] = pron(p), add = (date, title, o = {}) => { const t = o.t || stamp(date); if (t || o.undated) rows.push({ t: t || 9998, date, title, ...o }) }
  const kin = (x, a, b, c) => x.sex === 'F' ? a : x.sex === 'M' ? b : c, age = s => { const a = v.living ? null : ageAt(p, s); return a && a.n > 0 ? 'aged ' + (a.about ? 'about ' : '') + a.n : '' }
  const docs = data.docs.filter(d => d.person === id), evs = data.events.filter(e => e.person === id), same = (e, d) => year(e.date) === year(d.date) && (e.title.slice(0, 14) === d.title.slice(0, 14) || /marriage/i.test(e.title) && /marriage/i.test(d.title) && !/index/i.test(d.title))
  if (p.birth || p.place) add(p.birth, aside(p.birth) === 'baptised' ? 'Baptised' : 'Born', { place: p.place, n: -2, t: v.b })
  const used = new Set()
  for (const e of evs) { const d = docs.find(d => !used.has(d) && same(e, d)); if (d) used.add(d); add(e.date, e.title, { place: e.place, notes: e.notes, doc: d, age: age(e.date), ev: e.id }) }
  for (const d of docs) if (!used.has(d)) add(d.date, d.title, { place: d.place, doc: d, age: age(d.date), undated: 1 })
  const inLife = t => t > v.b && t <= (v.d || v.known + 1)
  for (const m of matesOf(p)) {
    const e = wedding(p, m); if (e && e.person !== id) add(e.date, 'Married ' + birthName(m), { place: e.place, who: m, age: age(e.date) })
    if (inLife(stamp(m.death))) add(m.death, kin(m, 'Wife', 'Husband', 'Partner') + ' ' + first(m) + ' died', { place: m.deathPlace, who: m, age: age(m.death), n: 1 })
  }
  for (const k of kidsOf(id)) {
    if (k.birth && inLife(stamp(k.birth) + .01)) add(k.birth, kin(k, 'Daughter', 'Son', 'Child') + ' ' + first(k) + ' born', { place: k.place, who: k, age: age(k.birth) })
    if (inLife(stamp(k.death))) { const a = ageAt(k, k.death); add(k.death, kin(k, 'Daughter', 'Son', 'Child') + ' ' + first(k) + ' died' + (a ? ', aged ' + (a.about ? 'about ' : '') + a.n : ''), { place: k.deathPlace, who: k, n: 1 }) }
  }
  for (const [x, who] of [[get(p.father), 'Father'], [get(p.mother), 'Mother']]) if (x && inLife(stamp(x.death))) add(x.death, who + ' ' + first(x) + ' died', { place: x.deathPlace, who: x, age: age(x.death), n: 1 })
  if (!v.living && !v.est) { const era = ERA.filter(([y]) => y > v.b + 2 && y <= (v.d || v.known)), top = era.filter(e => e[2]); for (const [y, t] of [...top, ...era.filter(e => !e[2]).slice(0, Math.max(0, 4 - top.length))]) add(String(y), t, { era: 1, age: age(String(y)), n: -1 }) }
  if (p.death || p.deathPlace) add(p.death, aside(p.death) === 'buried' ? 'Buried' : 'Died', { place: p.deathPlace, age: age(p.death), n: 2, t: v.d || 9997 })
  return rows.sort((a, b) => Math.floor(a.t) - Math.floor(b.t) || (a.n || 0) - (b.n || 0) || a.t - b.t)
}

/* ---------- one person: their story first, then their life in order, then family and sources ---------- */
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
/* A find worth showing off. They come from the "highlights" list in the family file. */
const findCard = h => { const d = data.docs.find(x => x.id === h.doc), tag = d ? 'button' : 'div'
  return '<' + tag + ' class="find"' + (d ? ' data-go="d/' + d.id + '"' : '') + '>' + (d && hasPic(d) ? '<img data-doc="' + d.id + '" alt="">' : '') + '<span><b>' + esc(h.title) + '</b><small>' + esc([h.date, h.place].filter(Boolean).join(' · ')) + '</small>' + paras(h.text).map(t => '<p>' + esc(t) + '</p>').join('') + (d ? '<em>See the record</em>' : '') + '</span></' + tag + '>' }
function person(id) {
  const p = get(id); if (!p) return go(homeView())
  const kids = kidsOf(id), partners = matesOf(p), sibs = sibsOf(p), par = [get(p.father), get(p.mother)].filter(Boolean), full = sheet.classList.contains('full')
  const born = (a, b) => (year(a.birth) || 9999) - (year(b.birth) || 9999), group = (t, l, cls = '') => l.length ? '<small>' + t + '</small><div class="' + cls + '">' + l.map(x => chip(x)).join('') + '</div>' : ''
  const block = (t, body) => body ? '<section><h3>' + t + '</h3>' + body + '</section>' : '', fold = (t, s) => s ? '<details><summary>' + t + '</summary><div class="body">' + s + '</div></details>' : ''
  const life = chronicle(p).map(r => {
    const body = '<b>' + (r.t < 9990 ? Math.floor(r.t) : '—') + '</b><span><i>' + esc(r.title) + (r.notes ? '. ' + esc(r.notes) : '') + '</i><small>' + esc([core(r.date) !== String(Math.floor(r.t)) && r.date, r.place, r.age].filter(Boolean).join(' · ')) + '</small></span>' + (r.doc && hasPic(r.doc) ? '<img data-doc="' + r.doc.id + '" alt="">' : '')
    return r.doc ? '<li><button data-go="d/' + r.doc.id + '">' + body + '</button></li>' : r.who ? '<li class="near"><button data-go="p/' + r.who.id + '" style="--k:' + colour(r.who) + '">' + body + '</button></li>' : '<li class="' + (r.era ? 'era' : '') + '"><div>' + body + '</div></li>'
  }).join('')
  const tale = biography(p), finds = data.highlights.filter(h => h.person === id)
  sheet.innerHTML = '<div class="grab"><div><h2>' + esc(p.name) + '<small>' + esc([relation(p), dates(p)].filter(Boolean).join(' · ')) + '</small></h2>' + btn('×', 'close', '', 'icon close" aria-label="Close') + '</div></div><div class="scroll">'
    + (maybe(p) ? '<span class="conf maybe">' + esc(p.confidence) + ': this link is not yet proved</span>' : '')
    + finds.map(findCard).join('')
    + (tale.length ? '<div class="bio">' + tale.map(t => '<p>' + esc(t) + '</p>').join('') + '</div>' : '<p class="soft">Nothing is recorded about ' + esc(first(p)) + ' yet beyond the name.</p>')
    + '<div class="acts jump">' + btn('Take the tour from ' + esc(first(p)), 'tour', id, 'btn dark') + (par.length + kids.length ? btn('Show only ' + esc(owns(p)) + ' line', 'scope', id) : '') + (view === 'tree' ? btn('See on the timeline', 'swap', id) : btn('See in the tree', 'swap', id)) + '</div>'
    + block('Life', life ? '<ol class="life">' + life + '</ol>' : '')
    + block('Family', '<div class="fam">' + group('Parents', par, 'two') + group(partners.length > 1 ? 'Partners' : 'Partner', partners) + group('Children', kids.sort(born)) + group('Brothers and sisters', sibs.sort(born)) + '</div>' + (par.length + kids.length + sibs.length ? '' : '<p class="soft">No relatives recorded yet.</p>'))
    + '<section>' + (maybe(p) ? '' : p.confidence ? '<p class="soft">' + esc(p.confidence === 'Confirmed by records' && p.source && !p.source.includes('http') ? 'Confirmed by the family' : p.confidence) + '</p>' : '') + fold('Research notes', link(p.notes || '')) + fold('Sources', link((p.source || '').replace(/(https?:\/\/\S+)\s+/g, '$1\n')))
    + fold('Edit on this device', '<div class="acts">' + btn('Edit details', 'edit', id) + (p.father ? '' : btn('Add father', 'addFather', id)) + (p.mother ? '' : btn('Add mother', 'addMother', id)) + btn('Add child', 'addChild', id) + btn('Add record', 'newDoc', id) + btn('Add event', 'newEvent', id) + (id === data.root ? '' : btn('Make home person', 'home', id)) + btn('Remove person', 'removePerson', id) + '</div>') + '</section></div>'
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
    if (Math.abs(d) < 6) sheet.classList.toggle('full'); else if (d < -50 || v < -.4) sheet.classList.add('full'); else if (d > 50 || v > .4) full && d < innerHeight * .55 ? sheet.classList.remove('full') : go(homeView())
  }
  s.onscroll = () => { if (s.scrollTop > 24) sheet.classList.add('full') }
}

/* ---------- one record ---------- */
function record(id) {
  const d = data.docs.find(x => x.id === id); if (!d) return go(homeView())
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
    if (confirm('Replace the tree on this device with this backup?')) { data = d; await after(homeView()) }
  } catch { alert('That file isn’t a Family Tree backup.') }
}
const sample = () => { const n = ['Alex Reed', 'James Reed', 'Ruth Lane', 'Henry Reed', 'Iris Bell', 'Arthur Lane', 'Mary Webb', 'William Reed', 'Ada Field', 'George Bell', 'Alice Wood', 'John Lane', 'Nora West', 'Samuel Webb', 'Rose Hill']; return { ...blank(), root: 1, people: [...n.map((name, i) => ({ name, id: i + 1, sex: i % 2 ? 'M' : 'F', birth: String(1987 - Math.floor(Math.log2(i + 1)) * 30 - i % 3), place: ['Bath', 'Bristol', 'Cardiff'][i % 3], father: i < 7 ? 2 * i + 2 : 0, mother: i < 7 ? 2 * i + 3 : 0, source: 'Fictional example' })), { id: 20, name: 'Clara Reed', sex: 'F', birth: '1929', place: 'Bristol', father: 8, mother: 9 }], docs: [{ id: 51, person: 4, title: 'A letter from Bristol', date: '1952', text: 'Dear Iris,\n\nThe new workshop opens on Monday. I can see the harbour from my bench.\n\nHenry', source: 'Fictional example' }], events: [{ id: 52, person: 4, title: 'A new workshop', date: '1952', place: 'Bristol' }] } }

/* ---------- actions and routing ---------- */
const remove = async (what, f, h) => { if (confirm('Remove this ' + what + '?')) { f(); await after(h) } }
const act = {
  gotIt() { toastBox.hidden = true; try { localStorage[view === 'timeline' ? 'tipTime' : 'tip'] = 1 } catch {} }, help() { dlg.close(); go('tree'); treeHelp() }, helpTime() { dlg.close(); go('timeline'); timeHelp() },
  menu() { modal('Family Tree', '<p class="soft">' + data.people.length + ' people · ' + data.docs.length + ' records' + (example ? '. This example is fictional.' : edited ? '. Your edits are saved on this device only.' : '') + '</p><div style="display:grid;gap:8px">' + (data.people.length ? btn('Take a tour', 'tours', '', 'btn dark') + btn('How to read the timeline', 'helpTime') : '') + btn('How to read the tree', 'help') + (innerHeight > 500 ? btn(upright ? 'Show ancestors to the right' : 'Show ancestors at the top', 'turnTree') : '') + btn('Printable summary', 'summary') + btn('Add a person', 'edit', 0) + btn('Download a backup', 'backup') + (edited && window.latest && !example ? btn('Undo all my edits', 'useLatest') : '') + (hosted?.enc ? btn('Lock on this device', 'lock') : '') + btn(example ? 'Leave the example' : 'Open a fictional example', 'example') + '</div>' + (example ? '' : '<label>Restore a backup<input type="file" accept=".json" id="restore"></label>')); const r = $('#restore'); if (r) r.onchange = () => r.files[0] && restore(r.files[0]) },
  search() { dlg.close(); query = ''; line = -1; go('people'); setTimeout(() => $('#q')?.focus(), 60) },
  fit() { if (view === 'timeline') { if (selected) go('timeline'); riverFit() } else if (selected) go('tree'); else stage(0, 1) },
  zoomIn() { view === 'timeline' ? riverZoom(1.6) : zoomTo(k * 1.5) }, zoomOut() { view === 'timeline' ? riverZoom(1 / 1.6) : zoomTo(k / 1.5) },
  turnTree() { upright = !upright; try { localStorage.upright = upright ? 1 : '' } catch {} dlg.close(); if (view === 'tree') stage(selected, 1); else go('tree') },
  close() { go(homeView()) }, swap(id) { go((view === 'tree' ? 't/' : 'p/') + id, 1) }, tour(id) { go(id ? 'tour/' + id : 'tour') }, tours() { tourMenu() }, climb(id) { dlg.close(); go('tour/' + id) }, climbGo(i) { tourShow(i) }, story() { dlg.close(); go('tour') },
  closeDoc() { const d = data.docs.find(x => '#d/' + x.id === location.hash); history.state?.in ? history.back() : go(d ? 'p/' + d.person : homeView()) }, closeModal() { dlg.close() }, turn(id) { history.replaceState(history.state, '', '#d/' + id); record(id) },
  scope(id) { if (selected) go('timeline'); else if (view !== 'timeline') go('timeline'); riverScope(id) },
  tourStep(n) { tourStep(n) }, tourEnd() { tourEnd() }, tourChapters() { tourChapters() }, tourGo(i) { dlg.close(); tourShow(i) }, tourPerson(id) { go('t/' + id) },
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
const views = { timeline: timelineView, tree: treeView, people, records, map, summary }
const tabs = [['timeline', 'Timeline', 'M3 7h9M8 12h13M5 17h10M3 7v0M8 12v0M5 17v0'], ['tree', 'Tree', 'M5 4v5h14V4M12 9v6M6 20v-5h12v5'], ['people', 'People', 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.300M18.500 14.500c2 .8 3 2.700 3 5.500'], ['records', 'Records', 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7'], ['map', 'Map', 'M12 21s-7-6-7-11.500a7 7 0 0 1 14 0C19 15 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5']]
/* A link to a person opens them where you are now: on the timeline or in the tree. */
const go = (h, as) => { if (!as && h.startsWith('p/') && stay === 't' && data.people.length) h = 't' + h.slice(1); if (location.hash === '#' + h) return route(); history.pushState({ in: 1 }, '', '#' + h); route() }
function redraw() { const y = scrollY; views[view](); scrollTo(0, y) }
function show(v) {
  if (v === view) return; scrolls[view] = scrollY; view = v
  $('nav').innerHTML = tabs.map(([id, t, d]) => '<button data-go="' + id + '"' + (id === v ? ' aria-current="page"' : '') + '>' + svg(d) + t + '</button>').join('')
  drawTools(); views[v](); scrollTo(0, scrolls[v] || 0)
}
function route() {
  const [h, id] = location.hash.slice(1).split('/')
  if (h === 'd') { if (!view) show(homeView()); return record(+id) }
  if (dlg.open) dlg.close()
  if (h !== 'tour' && tour) tourClose()
  if ((h === 'p' || h === 't') && get(id) && (h === 'p' || data.people.length)) {
    const v = h === 'p' ? 'tree' : 'timeline', same = v === 'tree' && view === 'tree' && scene?.id === +id, fresh = view !== v; stay = h; selected = +id
    if (fresh) show(v)
    person(+id); if (v === 'timeline') riverSelect(+id, fresh); else if (!same && !fresh) stage(+id, 1); drawTools(); return
  }
  if (h === 'tour' && data.people.length) { closeSheet(); show('timeline'); return tourOpen(get(id) ? +id : 0) }
  const had = selected, v = views[h] ? h : homeView(), fresh = view !== v; closeSheet(); if (v === 'tree') stay = 'p'; else if (v === 'timeline') stay = 't'
  show(v)
  if (view === 'tree' && had && !fresh && tree) stage(0, 1)
  if (view === 'timeline' && !fresh) riverSelect(0)
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go],[data-act]'); if (!b) return; if (b.dataset.go) return go(b.dataset.go); const id = b.dataset.id; act[b.dataset.act](id === '' || isNaN(id) ? id : +id) })
dlg.addEventListener('cancel', e => { if (dlg.className === 'view') { e.preventDefault(); act.closeDoc() } })
dlg.addEventListener('click', e => { if (e.target === dlg && dlg.className !== 'view') dlg.close() })
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); act.search() }
  else if (tour && !dlg.open && tourKey(e)) e.preventDefault()
  else if (e.key === 'Escape' && !dlg.open && selected) go(homeView())
  else if (dlg.open && dlg.className === 'view' && /^Arrow(Left|Right)$/.test(e.key)) $$('.turn button')[e.key === 'ArrowLeft' ? 0 : 1]?.click()
})
addEventListener('hashchange', route)
let sized = innerWidth, later
addEventListener('resize', () => { clearTimeout(later); later = setTimeout(() => { if (view === 'tree' && tree && data.people.length) { if (innerWidth === sized && !wide() && selected) return; sized = innerWidth; stage(selected) } else if (view === 'timeline') riverResize(); else if (view === 'map') map() }, 150) })
boot().catch(e => { console.error(e); main.innerHTML = '<div class="empty"><h1>The tree could not load</h1><p class="soft">Check your connection and reload the page.</p></div>' })
