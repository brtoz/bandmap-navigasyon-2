// Runs the page's own code from src/pages/index/index.ux with the band's modules replaced.
//   node --test tools/page.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

const ux = fs.readFileSync(new URL('../src/pages/index/index.ux', import.meta.url), 'utf8')
const script = ux
  .slice(ux.indexOf('<script>') + 8, ux.indexOf('</script>'))
  .replace(/^import .*$/gm, '')
  .replace('export default', 'return')

/** An open page, a clock that can be moved, and what the screen was told. */
function open() {
  const clock = { now: 1_000_000 }
  const screen = []
  const FakeDate = class extends Date { static now() { return clock.now } }
  const page = Function('interconnect', 'vibrator', 'brightness', 'app', 'Date', 'setInterval', 'clearInterval', script)(
    { instance: () => ({ getReadyState() {}, send() {} }) },
    { vibrate() {} },
    { setKeepScreenOn: (o) => screen.push(o.keepScreenOn) },
    { terminate() {} },
    FakeDate, () => 0, () => {},
  )
  const vm = JSON.parse(JSON.stringify(page.private))
  for (const [name, f] of Object.entries(page)) if (typeof f === 'function') vm[name] = f.bind(vm)
  vm.onInit()
  vm.onShow()
  const send = (msg) => vm.onPhoneMessage(JSON.stringify(msg))
  /** Time passes; the page's timer looks every 5 s. */
  const wait = (ms) => { for (let t = 0; t < ms; t += 5000) { clock.now += 5000; vm.checkLink(); vm.checkAwake() } }
  return { vm, screen, send, wait }
}

const turn = { t: 'nav', seq: 1, l: 'tr', m: 'turn_left', d: 120, s: 'Şehit Muhtar Caddesi', v: 48, lim: 50, eta: '14:45', rem: 2400, dur: 7, p: 35, map: { r: [106, 378, 106, 200, 20, 188], w: [106, 238, 106, 200, 62, 194], a: 12 } }
const arrive = { t: 'nav', seq: 2, l: 'tr', m: 'arrive', d: 0, s: 'Galata Kulesi', eta: '14:45', p: 100 }

test('a lost link takes the old instruction off the screen, and the next message restores it', () => {
  const { vm, send, wait } = open()
  send(turn)
  assert.equal(vm.tripLine, '7 dk · 14:45')
  wait(20000)
  assert.equal(vm.cardCls, 'go')
  wait(10000)
  assert.deepEqual(
    [vm.cardCls, vm.distText, vm.speedText, vm.limitText, vm.streetA, vm.tripLine, vm.remainCls, vm.hasMap, vm.noMapText, vm.arrowSrc],
    ['lost', '', '', '', 'Bağlantı yok', 'Telefona bakın', 'bad', false, '', '/common/img/m_lost.png'],
  )
  // The link may open again before the phone has said anything new.
  vm.setLinked(true)
  assert.equal(vm.cardCls, 'lost')
  send({ ...turn, seq: 2 })
  assert.deepEqual(
    [vm.cardCls, vm.distText, vm.speedText, vm.limitText, vm.tripLine, vm.hasMap, vm.arrowSrc],
    ['go', '120 m', '48', '50', '7 dk · 14:45', true, '/common/img/m_left.png'],
  )
})

test('after an arrival silence is no lost link', () => {
  const { vm, send, wait } = open()
  send(turn)
  send(arrive)
  wait(60000)
  assert.deepEqual([vm.cardCls, vm.noMapText, vm.tripLine, vm.remainText, vm.distText], ['go', 'Vardınız', '14:45', '', ''])
  send({ t: 'stop' })
  assert.deepEqual([vm.cardCls, vm.noMapText, vm.tripLine], ['idle', 'Harita bekleniyor', 'Hazır'])
})

test('without a trip a closed link is only a notice', () => {
  const { vm } = open()
  vm.setLinked(false)
  assert.deepEqual([vm.cardCls, vm.tripLine, vm.streetA, vm.streetB], ['idle', 'Bağlantı yok', 'Telefonda rota', 'başlatın'])
})

test('the screen is kept on only while something happens', () => {
  const { vm, screen, send, wait } = open()
  assert.deepEqual(screen, [true])
  for (let i = 0; i < 30; i++) { send({ ...turn, seq: i }); wait(10000) }
  assert.deepEqual(screen, [true])
  wait(130000)
  assert.deepEqual(screen, [true, false])
  send(turn)
  assert.deepEqual(screen, [true, false, true])
  vm.onHide()
  send(turn)
  assert.deepEqual(screen, [true, false, true, false])
})

test('repeated arrival messages do not keep the screen on', () => {
  const { screen, send, wait } = open()
  send(turn)
  for (let i = 2; i < 20; i++) { send({ ...arrive, seq: i }); wait(10000) }
  assert.deepEqual(screen, [true, false])
  send({ ...turn, seq: 20 })
  assert.deepEqual(screen, [true, false, true])
})

test('swipes and "back" are left to the band, or its gesture for leaving the app stops working', () => {
  assert.doesNotMatch(ux, /@(swipe|touch\w*|longpress)=/)
  assert.doesNotMatch(script, /onBackPress/)
})
