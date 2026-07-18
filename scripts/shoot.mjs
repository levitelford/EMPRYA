// Architectural still-shoot: loads the scene headless (real GPU), moves the
// camera through a fixed set of compositions, and saves PNGs for review.
import { chromium } from 'playwright'
import path from 'node:path'

const OUT_DIR = process.env.SHOOT_OUT ?? path.dirname(new URL(import.meta.url).pathname)
const URL_UNDER_TEST = process.env.SHOOT_URL ?? 'http://localhost:5173/'

const POSES = [
  { name: 'hero-se', pos: [27, 4.4, 31], tgt: [-0.5, 2.9, 0], tod: 0.5 },
  { name: 'front-south', pos: [1, 2.6, 42], tgt: [1, 3.2, 0], tod: 0.33 },
  { name: 'rear-nw-golden', pos: [-27, 4.6, -28], tgt: [1, 3.0, -2], tod: 0.67 },
  { name: 'rear-sunset', pos: [-1, 3.0, -46], tgt: [-1, 3.2, 0], tod: 0.83 },
  { name: 'rear-night', pos: [-16.5, 2.3, -20], tgt: [4, 3.2, -6], tod: 1.0 },
  { name: 'hero-night', pos: [27, 4.4, 31], tgt: [-0.5, 2.9, 0], tod: 1.0 },
  { name: 'back-day', pos: [-1, 3.0, -46], tgt: [-1, 3.2, 0], tod: 0.4 },
]

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await page.goto(URL_UNDER_TEST, { waitUntil: 'domcontentloaded' })

// Wait for the scene (controls handle appears once mounted)
await page.waitForFunction(() => !!window.__EP_CONTROLS, null, { timeout: 60000 })
await page.waitForTimeout(4500) // shaders, shadow bake, intro settle

for (const pose of POSES) {
  await page.evaluate(({ pos, tgt, tod }) => {
    if (typeof tod === 'number' && window.__EP_SET_TOD) window.__EP_SET_TOD(tod)
    window.__EP_CONTROLS.setLookAt(pos[0], pos[1], pos[2], tgt[0], tgt[1], tgt[2], false)
  }, pose)
  await page.waitForTimeout(2600)
  const file = path.join(OUT_DIR, `shot-${pose.name}.png`)
  await page.screenshot({ path: file })
  console.log('saved', file)
}

await browser.close()
