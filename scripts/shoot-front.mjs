import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const OUT = new URL('../renders/front/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true,
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const errs = []
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!window.__EP_CONTROLS && !!window.__EP_SET_TOD, null, { timeout: 60000 })
await page.waitForTimeout(4500)
async function shot(name, tod, pos, tgt) {
  await page.evaluate(([t, p, g]) => {
    window.__EP_SET_TOD(t)
    window.__EP_CONTROLS.setLookAt(p[0], p[1], p[2], g[0], g[1], g[2], false)
  }, [tod, pos, tgt])
  await page.waitForTimeout(2600)
  await page.screenshot({ path: OUT + name + '.png' })
}
await shot('01-front-straight-dusk', 0.83, [0.8, 2.2, 26], [0.8, 3.6, 0])
await shot('02-front-quarter-dusk', 0.83, [24, 4.6, 29], [0, 3.0, 0])
await shot('03-entrance-dusk', 0.83, [1.5, 1.9, 12.5], [-5.3, 2.2, 0.7])
await shot('04-front-day', 0.4, [24, 4.6, 29], [0, 3.0, 0])
await shot('05-front-night', 1.0, [0.8, 2.2, 26], [0.8, 3.6, 0])
console.log(JSON.stringify({ errs }))
await browser.close()
