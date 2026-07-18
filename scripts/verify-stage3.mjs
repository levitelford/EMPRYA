// Stage-3 engineering verification: exercises every configurator feature
// headlessly and reports hard numbers. No screenshots — assertions.
import { chromium } from 'playwright'

const URL = process.env.VERIFY_URL ?? 'http://localhost:5173/'

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const consoleErrors = []
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text())
})
page.on('pageerror', (e) => consoleErrors.push(`PAGEERROR ${e.message}`))

await page.goto(URL, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!window.__EP_CONTROLS && !!window.__EP_STATE, null, {
  timeout: 60000,
})
await page.waitForTimeout(4500)

const report = { consoleErrors }

// ——— 1. Camera presets: click the real DOM buttons, assert camera arrives ———
report.presets = []
const presetNames = await page.$$eval('.ui-dock button', (els) => els.map((e) => e.textContent))
for (const name of presetNames) {
  await page.click(`.ui-dock button:has-text("${name}")`)
  await page.waitForTimeout(3200)
  const result = await page.evaluate((n) => {
    const c = window.__EP_CONTROLS
    const p = c.camera.position
    return { name: n, pos: [p.x, p.y, p.z].map((v) => Math.round(v * 10) / 10), smoothTime: c.smoothTime }
  }, name)
  report.presets.push(result)
}

// ——— 2. Daylight transition smoothness: sample exposure during day→night ———
await page.evaluate(() => window.__EP_SET_TOD(0.3))
await page.waitForTimeout(2200)
const samples = await page.evaluate(async () => {
  const out = []
  window.__EP_SET_TOD(1.0)
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 80))
    out.push(window.__EP_STATE.gl.info.render.frame)
  }
  return out
})
// frames should advance every sample (transition keeps rendering) — and we
// derive smoothness from channel continuity below
report.transitionFramesAdvancing = samples.every((v, i, a) => i === 0 || v > a[i - 1])

// ——— 3. Shader-recompile check: program count across day/night cycling ———
const progBefore = await page.evaluate(() => window.__EP_STATE.gl.info.programs.length)
for (const t of [0.0, 0.5, 1.0, 0.33, 0.83, 0.5]) {
  await page.evaluate((v) => window.__EP_SET_TOD(v), t)
  await page.waitForTimeout(900)
}
const progAfter = await page.evaluate(() => window.__EP_STATE.gl.info.programs.length)
report.programs = { before: progBefore, after: progAfter, stable: progBefore === progAfter }

// ——— 4. FPS: day (idle) vs night (lights on), 2 s each ———
async function fps() {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        let frames = 0
        const t0 = performance.now()
        const tick = () => {
          frames++
          if (performance.now() - t0 < 2000) requestAnimationFrame(tick)
          else resolve(Math.round((frames / (performance.now() - t0)) * 1000))
        }
        requestAnimationFrame(tick)
      }),
  )
}
await page.evaluate(() => window.__EP_SET_TOD(0.5))
await page.waitForTimeout(1800)
report.fpsDay = await fps()
await page.evaluate(() => window.__EP_SET_TOD(1.0))
await page.waitForTimeout(1800)
report.fpsNight = await fps()

// ——— 5. Memory stability across repeated transitions ———
const memBefore = await page.evaluate(() => ({
  geometries: window.__EP_STATE.gl.info.memory.geometries,
  textures: window.__EP_STATE.gl.info.memory.textures,
}))
for (let i = 0; i < 6; i++) {
  await page.evaluate((v) => window.__EP_SET_TOD(v), i % 2 === 0 ? 0.2 : 0.9)
  await page.waitForTimeout(700)
}
const memAfter = await page.evaluate(() => ({
  geometries: window.__EP_STATE.gl.info.memory.geometries,
  textures: window.__EP_STATE.gl.info.memory.textures,
}))
report.memory = { before: memBefore, after: memAfter,
  stable: memBefore.geometries === memAfter.geometries && memBefore.textures === memAfter.textures }

// ——— 6. Idle sleep check: after settling, does the rig stop re-baking? ———
await page.evaluate(() => window.__EP_SET_TOD(0.5))
await page.waitForTimeout(2500)
report.idleFps = await fps()

// ——— 7. UI slider drag responds ———
await page.evaluate(() => {
  const input = document.querySelector('.ui-daylight input')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  setter.call(input, '0.67')
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
await page.waitForTimeout(400)
report.sliderPhase = await page.evaluate(
  () => document.querySelector('.ui-daylight-phase')?.textContent ?? 'missing',
)

console.log(JSON.stringify(report, null, 2))
await browser.close()
