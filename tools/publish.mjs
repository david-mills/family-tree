// Builds the website in site/: the app plus an encrypted copy of the tree.
// The passphrase lives in publish-secret.json, which stays on this computer.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
const root = path.dirname(new URL(import.meta.url).pathname), at = (...p) => path.join(root, ...p)
const { passphrase, salt, tree } = JSON.parse(fs.readFileSync(at('publish-secret.json'), 'utf8')), iter = 600000
if (!(passphrase?.split('-').length >= 6)) throw Error('publish-secret.json needs a passphrase of six or more words')
const key = crypto.pbkdf2Sync(passphrase, Buffer.from(salt, 'base64'), iter, 32, 'sha256')
const mac = crypto.createHmac('sha256', key).update('names and nonces').digest()
const keyed = (use, b) => crypto.createHmac('sha256', mac).update(use).update(b).digest()
// The nonce depends on the content, so an unchanged file encrypts to the same bytes and Git stays small.
const lock = b => { const iv = keyed('iv', b).subarray(0, 12), c = crypto.createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(b), c.final(), c.getAuthTag()]) }
const out = at('site'), keep = new Set(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-'))
for (const d of ['data/i', 'data/t']) fs.mkdirSync(path.join(out, d), { recursive: true })
const put = (f, b) => { keep.add(f); fs.writeFileSync(path.join(out, f), b) }
const data = JSON.parse(fs.readFileSync(at(tree), 'utf8'))
for (const d of data.docs) {
  const m = /^data:image\/jpeg;base64,(.+)$/s.exec(d.file || ''); if (!m) { if (d.file) throw Error('Only JPEG scans can be published: ' + d.title); continue }
  const img = Buffer.from(m[1], 'base64'), name = keyed('name', img).toString('hex').slice(0, 20), a = path.join(tmp, name + '.jpg'), b = path.join(tmp, name + '-t.jpg')
  if (!keep.has('data/i/' + name + '.bin')) {
    fs.writeFileSync(a, img); execFileSync('sips', ['-Z', '520', '-s', 'formatOptions', '60', a, '--out', b], { stdio: 'ignore' })
    put('data/i/' + name + '.bin', lock(img)); put('data/t/' + name + '.bin', lock(fs.readFileSync(b)))
  }
  delete d.file; d.src = name
}
fs.rmSync(tmp, { recursive: true })
const json = Buffer.from(JSON.stringify(data)), v = keyed('version', json).toString('hex').slice(0, 12)
put('data/family.bin', lock(json)); put('data/meta.json', JSON.stringify({ v, enc: true, salt, iter }))
for (const d of ['data', 'data/i', 'data/t']) for (const f of fs.readdirSync(path.join(out, d))) if (/\.(bin|json)$/.test(f) && !keep.has(d + '/' + f)) fs.unlinkSync(path.join(out, d, f))
for (const f of fs.readdirSync(at('archive/dist'))) fs.copyFileSync(at('archive/dist', f), path.join(out, f))
fs.mkdirSync(path.join(out, 'tools'), { recursive: true }); fs.copyFileSync(at('publish.mjs'), path.join(out, 'tools/publish.mjs')); fs.writeFileSync(path.join(out, '.nojekyll'), '')
console.log('site/ ready:', data.people.length, 'people,', keep.size, 'data files, version', v)
