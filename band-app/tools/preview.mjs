#!/usr/bin/env node
// Writes preview.html: the band page drawn in a browser from the real template, styles and
// plotting code in src/pages/index/index.ux, for a few sample states. A check of layout and
// logic before installing on a band. It is not the band's renderer: fonts and details differ.
//   node tools/preview.mjs [out.html]
//   BANDMAP_FRAMES=frames.json node tools/preview.mjs [out.html]   (messages recorded from the phone app)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const ux = fs.readFileSync(path.join(here, '../src/pages/index/index.ux'), 'utf8')
const between = (a, b) => ux.slice(ux.indexOf(a) + a.length, ux.indexOf(b))
const template = between('<template>', '</template>')
const style = between('<style>', '</style>')
// The page's script, with imports dropped and the component object captured.
const script = between('<script>', '</script>')
  .replace(/^import .*$/gm, '')
  .replace('export default', 'window.__page =')
const img = 'file://' + path.join(here, '../src')

const samples = [
  { label: 'Açılış', messages: [] },
  { label: 'Açılış, ayrıntı', toggle: true, messages: [] },
  { label: 'Harita: sola dönüş', messages: [{ t: 'nav', seq: 1, l: 'tr', m: 'turn_left', d: 120, s: 'Şehit Muhtar Caddesi', v: 34, lim: 50, eta: '14:45', rem: 2400, dur: 7, p: 35, map: { r: [106, 378, 106, 200, 20, 188, -4, 186], s: [106, 270, 140, 270, 60, 194, 60, 160, 106, 200, 106, 166], m: [106, 200], w: [106, 238, 106, 200, 62, 194], a: 12 } }] },
  { label: 'Harita: virajlı yol', messages: [{ t: 'nav', seq: 2, l: 'tr', m: 'slight_right', d: 650, s: 'İstiklal Caddesi', v: 47, eta: '14:45', rem: 1900, dur: 5, p: 55, map: { r: [98, 378, 106, 320, 108, 250, 92, 200, 84, 150, 112, 104, 160, 70, 214, 50], s: [107, 286, 130, 283, 92, 200, 70, 192, 84, 150, 62, 152], m: [160, 70], w: [130, 92, 160, 70, 202, 54], a: 3 } }] },
  { label: 'Ayrıntı görünümü', toggle: true, messages: [{ t: 'nav', seq: 3, l: 'tr', m: 'turn_right', d: 200, s: 'Atatürk Bulvarı', v: 47, el: 50, eta: '14:45', rem: 1900, dur: 5, p: 55 }] },
  { label: 'Harita verisi yok', messages: [{ t: 'nav', seq: 4, l: 'tr', m: 'straight', d: 12300, s: 'Meclis-i Mebusan Caddesi', v: 40, eta: '14:45', rem: 1200, dur: 3, p: 70 }] },
  { label: 'Rota dışı', messages: [{ t: 'nav', seq: 6, l: 'tr', o: 1, m: 'turn_left', d: 300, s: 'Borsa Caddesi', v: 4, eta: '16:54', rem: 19700, dur: 262, p: 2, map: { r: [106, 378, 104, 300, 112, 230, 106, 160, 60, 110], s: [104, 300, 82, 298], m: [106, 160] } }] },
  { label: 'Bağlantı koptu', silent: 26000, messages: [{ t: 'nav', seq: 7, l: 'tr', m: 'turn_left', d: 120, s: 'Şehit Muhtar Caddesi', v: 34, lim: 50, eta: '14:45', rem: 2400, dur: 7, p: 35, map: { r: [106, 378, 106, 200, 20, 188], m: [106, 200], w: [106, 238, 106, 200, 62, 194], a: 12 } }] },
  { label: 'Varış', silent: 26000, messages: [{ t: 'nav', seq: 5, l: 'tr', m: 'arrive', d: 0, s: 'Galata Kulesi', eta: '14:45', p: 100 }] },
  { label: 'Varış, ayrıntı', toggle: true, messages: [{ t: 'nav', seq: 8, l: 'tr', m: 'arrive', d: 0, s: 'Galata Kulesi', eta: '14:45', p: 100 }] },
]

// With BANDMAP_FRAMES=<file of phone messages>, show frames from a recorded trip instead.
if (process.env.BANDMAP_FRAMES) {
  const frames = JSON.parse(fs.readFileSync(process.env.BANDMAP_FRAMES, 'utf8')).filter((f) => f.map)
  const picks = (process.env.BANDMAP_PICK || '0.05,0.2,0.4,0.6,0.8,0.95').split(',').map(Number)
  samples.length = 0
  for (const p of picks) {
    const f = frames[Math.min(frames.length - 1, Math.floor(frames.length * p))]
    samples.push({ label: `#${f.seq} · ${f.m}`, messages: [f] })
  }
}

const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#15171c;font-family:"MiSans","Noto Sans","DejaVu Sans",sans-serif;display:flex;flex-wrap:wrap;gap:36px;padding:32px 36px;align-items:flex-start}
.col{display:flex;flex-direction:column;align-items:center;gap:12px}.cap{color:#aab;font-size:15px}
.frame{width:212px;height:520px;border-radius:106px;overflow:hidden;outline:5px solid #3a3d45;position:relative}
/* Vela defaults: every div is a flex row with border-box sizing; text is one clipped box. */
:where(.frame) div{display:flex;box-sizing:border-box;flex-shrink:0;position:relative;border-style:solid;border-width:0}
.frame .t{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex-shrink:0}
.frame .t.wrap{white-space:normal}
${style.replace(/lines:\s*(\d+);/g, '').replace(/position: absolute;/g, 'position: absolute !important;')}
</style><body><script>
const interconnect = { instance: () => ({ getReadyState() {}, send() {} }) }
const vibrator = { vibrate() {} }, brightness = { setKeepScreenOn() {} }, app = { terminate() {} }
${script}
const TEMPLATE = ${JSON.stringify(template)}
const SAMPLES = ${JSON.stringify(samples)}
function value(expr, scope) { return Function(...Object.keys(scope), 'return (' + expr + ')')(...Object.values(scope)) }
function fill(text, scope) { return text.replace(/\\{\\{(.*?)\\}\\}/g, (_, e) => { const v = value(e, scope); return v == null ? '' : v }) }
function build(node, scope, out) {
  if (node.nodeType === 3) { if (node.textContent.trim()) out.append(fill(node.textContent, scope)); return }
  if (node.nodeType !== 1) return
  const cond = node.getAttribute('if')
  if (cond && !value(cond.replace(/[{}]/g, ''), scope)) return
  const list = node.getAttribute('for')
  const items = list ? value(list.replace(/[{}]/g, ''), scope) : [null]
  for (const item of items) {
    const s = list ? { ...scope, $item: item } : scope
    // An HTML parser reads <image> as <img>.
    const tag = node.tagName.toLowerCase() === 'img' ? 'image' : node.tagName.toLowerCase()
    const el = document.createElement(tag === 'image' ? 'img' : 'div')
    el.className = fill(node.getAttribute('class') || '', s) + (tag === 'text' ? ' t' : '')
    if (node.getAttribute('style')) el.style.cssText = fill(node.getAttribute('style'), s)
    if (tag === 'image') el.src = ${JSON.stringify(img)} + fill(node.getAttribute('src'), s)
    for (const child of node.childNodes) build(child, s, el)
    out.append(el)
  }
}
window.onload = () => {
  const doc = new DOMParser().parseFromString(TEMPLATE, 'text/html')
  for (const sample of SAMPLES) {
    const vm = { ...JSON.parse(JSON.stringify(__page.private)) }
    for (const [k, f] of Object.entries(__page)) if (typeof f === 'function') vm[k] = f.bind(vm)
    vm.reply = () => {}
    vm.onInit()
    for (const m of sample.messages) vm.onPhoneMessage(JSON.stringify(m))
    if (sample.toggle) vm.toggleView()
    // The phone has been silent this long, as the page's own timer would find.
    if (sample.silent) { vm.lastRxAt -= sample.silent; vm.checkLink() }
    if (sample.after) { vm.glideFrom -= sample.after; vm.moveMap() }
    const col = document.createElement('div'); col.className = 'col'
    const frame = document.createElement('div'); frame.className = 'frame'
    for (const child of doc.body.childNodes) build(child, vm, frame)
    const cap = document.createElement('div'); cap.className = 'cap'; cap.textContent = sample.label
    col.append(frame, cap); document.body.append(col)
  }
}
</script>`
const out = process.argv[2] || path.join(here, '../preview.html')
fs.writeFileSync(out, html)
console.log('wrote', out)
