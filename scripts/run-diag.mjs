// Headless autodiag runner for the EMPRYA engine.
// Launches Chromium with the real GPU (ANGLE Metal), loads ?autodiag=1,
// waits for the staged bisection to finish, and writes results + any
// captured black-frame PNGs to the scratchpad.
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT_DIR = process.env.DIAG_OUT ?? path.dirname(new URL(import.meta.url).pathname)
const URL_UNDER_TEST = process.env.DIAG_URL ?? 'http://localhost:5173/?autodiag=1'
const TIMEOUT_MS = Number(process.env.DIAG_TIMEOUT ?? 300000)

const args = [
  // Force hardware GL through ANGLE/Metal — never SwiftShader, since the
  // artifact under investigation is GPU-path dependent.
  '--use-gl=angle',
  '--use-angle=metal',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
]

const browser = await chromium.launch({ headless: true, args })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })

page.on('console', (msg) => {
  const t = msg.text()
  if (t.includes('EP-DIAG') || t.includes('EP-AUTODIAG') || msg.type() === 'error') {
    console.log(`PAGE[${msg.type()}] ${t}`)
  }
})
page.on('pageerror', (err) => console.log('PAGEERROR', err.message))

console.log('loading', URL_UNDER_TEST)
await page.goto(URL_UNDER_TEST, { waitUntil: 'domcontentloaded' })

// Healthy-frame screenshot for visual QA (composited page, real pipeline).
await page.waitForTimeout(6000)
await page.screenshot({ path: path.join(OUT_DIR, 'healthy-frame.png') })
console.log('saved healthy-frame.png')

// Progress heartbeat while the staged run executes.
const started = Date.now()
let finished = null
while (Date.now() - started < TIMEOUT_MS) {
  await page.waitForTimeout(5000)
  const state = await page.evaluate(() => ({
    gpu: window.__EP_GPU ?? null,
    done: window.__EP_AUTODIAG ?? null,
    partial: (() => {
      try { return localStorage.getItem('EP_AUTODIAG') } catch { return null }
    })(),
    overlay: (() => {
      const el = [...document.querySelectorAll('div')].find(
        (d) => d.textContent && d.textContent.startsWith('EP diag'),
      )
      return el ? el.textContent : null
    })(),
  }))
  if (state.overlay) console.log('---\n' + state.overlay.split('\n').pop())
  if (state.done) { finished = state; break }
}

if (!finished) {
  console.log('TIMEOUT — dumping partial state')
  finished = await page.evaluate(() => ({
    gpu: window.__EP_GPU ?? null,
    done: null,
    partial: (() => {
      try { return localStorage.getItem('EP_AUTODIAG') } catch { return null }
    })(),
  }))
}

const shots = await page.evaluate(() => (window.__EP_SHOTS ?? []).map((s, i) => ({
  index: i, config: s.config, dist: s.dist, bucket: s.bucket, dataUrl: s.dataUrl,
})))

for (const shot of shots) {
  const file = path.join(OUT_DIR, `blackframe-${shot.index}-${shot.bucket}-${shot.dist}m.png`)
  fs.writeFileSync(file, Buffer.from(shot.dataUrl.split(',')[1], 'base64'))
  console.log('saved', file, `(config: ${shot.config})`)
}

const payload = {
  gpu: finished.gpu,
  result: finished.done ?? (finished.partial ? JSON.parse(finished.partial) : null),
}
fs.writeFileSync(path.join(OUT_DIR, 'diag-results.json'), JSON.stringify(payload, null, 2))
console.log('GPU:', finished.gpu)
console.log('WROTE diag-results.json; done =', Boolean(finished.done))

await browser.close()
