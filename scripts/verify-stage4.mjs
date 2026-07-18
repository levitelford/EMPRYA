// Stage-4 engineering verification: the configurator drawer, finish
// switching and the unified control panel — exercised through the real DOM,
// asserted against the live scene graph. Also captures variant renders.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const URL = process.env.VERIFY_URL ?? 'http://localhost:5173/'
const OUT = new globalThis.URL('../renders/variants/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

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
await page.waitForFunction(
  () => !!window.__EP_CONTROLS && !!window.__EP_STATE && !!window.__EP_FINISHES,
  null,
  { timeout: 60000 },
)
await page.waitForTimeout(4500)

const report = { consoleErrors }

const opt = (group, label) => `.ui-opt-row[aria-label="${group}"] .ui-opt:has-text("${label}")`
const settle = () => page.waitForTimeout(1400)

// ——— 1. Unified control panel: dock + daylight live in ONE component ———
report.panel = await page.evaluate(() => {
  const panel = document.querySelector('.ui-panel')?.getBoundingClientRect()
  const dock = document.querySelector('.ui-panel .ui-dock')?.getBoundingClientRect()
  const day = document.querySelector('.ui-panel .ui-daylight')?.getBoundingClientRect()
  if (!panel || !dock || !day) return { unified: false }
  const inside = (r) =>
    r.left >= panel.left && r.right <= panel.right && r.top >= panel.top && r.bottom <= panel.bottom
  return {
    unified: inside(dock) && inside(day),
    dockAboveSlider: dock.bottom <= day.top + 1,
    centredX: Math.abs((panel.left + panel.right) / 2 - window.innerWidth / 2) < 2,
  }
})

// ——— 2. Drawer opens on a real click; panel shifts with it ———
const panelXBefore = await page.evaluate(
  () => document.querySelector('.ui-panel').getBoundingClientRect().x,
)
await page.click('.ui-topbar button:has-text("Configure")')
await page.waitForTimeout(900)
report.drawer = await page.evaluate((x0) => {
  const d = document.querySelector('.ui-drawer').getBoundingClientRect()
  const p = document.querySelector('.ui-panel').getBoundingClientRect()
  return {
    open: d.right <= window.innerWidth && d.left > window.innerWidth * 0.6,
    panelShifted: p.x < x0 - 100,
    panelClearOfDrawer: p.right < d.left,
  }
}, panelXBefore)

// ——— 3. Finish switching: every option, real DOM clicks, live assertions ———
const progBefore = await page.evaluate(() => window.__EP_STATE.gl.info.programs.length)

// Stone → White Render: stone uniforms morph to the render target
await page.click(opt('Stone', 'White Render'))
await settle()
report.stoneRender = await page.evaluate(() => {
  const ch = window.__EP_FINISH_CHANNELS
  return {
    joint: Math.round(ch.stoneJoint.value * 100) / 100,
    lightHex: `#${ch.stoneLight.getHexString()}`,
    selected: window.__EP_FINISHES.get().stone,
  }
})

// Frames → Bronze, then White
await page.click(opt('Frames', 'Bronze'))
await settle()
report.framesBronze = await page.evaluate(() => ({
  hex: `#${window.__EP_FINISH_CHANNELS.frameColor.getHexString()}`,
  metalness: Math.round(window.__EP_FINISH_CHANNELS.frameMetalness.value * 100) / 100,
}))
await page.click(opt('Frames', 'White'))
await settle()

// Timber → None: fins retract and hide; soffit heads to plaster
await page.click(opt('Timber', 'None'))
await page.waitForTimeout(2200)
report.timberNone = await page.evaluate(() => {
  const fins = window.__EP_STATE.scene.getObjectByName('screen-fins')
  const ch = window.__EP_FINISH_CHANNELS
  return {
    finsVisible: fins?.visible ?? 'missing',
    presence: Math.round(ch.timberPresence.value * 1000) / 1000,
    soffitHex: `#${ch.soffitLight.getHexString()}`,
  }
})

// Timber → Oak: fins return with the new species
await page.click(opt('Timber', 'Oak'))
await page.waitForTimeout(2200)
report.timberOak = await page.evaluate(() => {
  const fins = window.__EP_STATE.scene.getObjectByName('screen-fins')
  return {
    finsVisible: fins?.visible ?? 'missing',
    timberHex: `#${window.__EP_FINISH_CHANNELS.timberLight.getHexString()}`,
  }
})

// Roof → Dark
await page.click(opt('Roof', 'Dark'))
await settle()
report.roofDark = await page.evaluate(
  () => `#${window.__EP_FINISH_CHANNELS.roofColor.getHexString()}`,
)

// ——— 4. Pool section: switches ———
await page.click('.ui-sec-head:has-text("Pool")')
await page.waitForTimeout(600)
await page.click('.ui-switch[aria-label="Pool"]')
await page.waitForTimeout(2200)
report.poolOff = await page.evaluate(() => {
  const pool = window.__EP_STATE.scene.getObjectByName('pool')
  const glow = window.__EP_STATE.scene.getObjectByName('pool-lights')
  return {
    poolVisible: pool?.visible ?? 'missing',
    poolY: Math.round((pool?.position.y ?? 9) * 100) / 100,
    glowVisible: glow?.visible ?? 'missing',
    lightingDisabled: document.querySelector('.ui-switch[aria-label="Pool Lighting"]')?.disabled,
  }
})
await page.click('.ui-switch[aria-label="Pool"]')
await page.waitForTimeout(2200)
report.poolBackOn = await page.evaluate(() => {
  const pool = window.__EP_STATE.scene.getObjectByName('pool')
  return { poolVisible: pool?.visible, poolY: Math.round(pool.position.y * 100) / 100 }
})
// Pool lighting off at night: the pool point light must go dark
await page.evaluate(() => window.__EP_SET_TOD(1.0))
await page.waitForTimeout(2500)
await page.click('.ui-switch[aria-label="Pool Lighting"]')
await page.waitForTimeout(1600)
report.poolLightOffAtNight = await page.evaluate(() => {
  let poolLight = null
  window.__EP_STATE.scene.traverse((o) => {
    if (o.isPointLight && o.color.getHexString() === '5fc5da') poolLight = o
  })
  return { intensity: Math.round((poolLight?.intensity ?? -1) * 1000) / 1000 }
})
await page.click('.ui-switch[aria-label="Pool Lighting"]')
await page.evaluate(() => window.__EP_SET_TOD(0.5))
await page.waitForTimeout(2000)

// ——— 5. THE recompile assertion: programs stable across every flip ———
await page.click('.ui-sec-head:has-text("Exterior")')
await page.waitForTimeout(600)
for (const [g, l] of [
  ['Stone', 'Limestone'], ['Stone', 'Travertine'],
  ['Frames', 'Black'], ['Timber', 'Walnut'], ['Roof', 'Light'],
]) {
  await page.click(opt(g, l))
  await page.waitForTimeout(500)
}
await page.waitForTimeout(1800)
const progAfter = await page.evaluate(() => window.__EP_STATE.gl.info.programs.length)
report.programs = { before: progBefore, after: progAfter, stable: progBefore === progAfter }

// ——— 6. FPS during a live finish morph (drawer open) ———
async function fps(ms = 2000) {
  return page.evaluate(
    (dur) =>
      new Promise((resolve) => {
        let frames = 0
        const t0 = performance.now()
        const tick = () => {
          frames++
          if (performance.now() - t0 < dur) requestAnimationFrame(tick)
          else resolve(Math.round((frames / (performance.now() - t0)) * 1000))
        }
        requestAnimationFrame(tick)
      }),
    ms,
  )
}
await page.click(opt('Stone', 'White Render'))
report.fpsDuringMorph = await fps(1200)
await page.click(opt('Stone', 'Travertine'))
await settle()

// ——— 7. Settings: functional metrics ———
await page.click('.ui-sec-head:has-text("Settings")')
await page.waitForTimeout(1500)
report.settings = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.ui-sec.open .ui-row')].map((r) =>
    r.textContent.trim(),
  )
  const active = document.querySelector(
    '.ui-opt-row[aria-label="Quality preset"] .ui-opt.active',
  )
  return { rows, qualityActive: active?.textContent ?? 'missing' }
})
report.settingsFpsSane = /FPS(\d+)/.test(report.settings.rows[0] ?? '')
  ? Number(report.settings.rows[0].replace('FPS', '')) > 20
  : false

// ——— 8. Variant renders for visual review ———
async function shot(name, { finish, tod, cam }) {
  if (finish) await page.evaluate((f) => window.__EP_FINISHES.set(f), finish)
  if (tod !== undefined) await page.evaluate((t) => window.__EP_SET_TOD(t), tod)
  if (cam) {
    await page.evaluate(
      ([p, t]) => window.__EP_CONTROLS.setLookAt(p[0], p[1], p[2], t[0], t[1], t[2], false),
      cam,
    )
  }
  await page.waitForTimeout(2400)
  await page.screenshot({ path: `${OUT}${name}.png` })
}
// Close the drawer for clean scene shots
await page.click('.ui-close')
await page.waitForTimeout(900)

const HERO = [[27, 4.4, 31], [-0.5, 2.9, 0]]
// The Pool preset pose — frames the reflecting pool in the foreground.
const REAR = [[-16.5, 2.3, -20], [4, 3.2, -6]]
await shot('01-default-travertine-black-walnut', {
  finish: { stone: 'travertine', frames: 'black', timber: 'walnut', roof: 'light', pool: true, poolLight: true },
  tod: 0.45, cam: HERO,
})
await shot('02-limestone-bronze-oak', {
  finish: { stone: 'limestone', frames: 'bronze', timber: 'oak' }, tod: 0.45, cam: HERO,
})
await shot('03-render-white-none-darkroof', {
  finish: { stone: 'render', frames: 'white', timber: 'none', roof: 'dark' }, tod: 0.45, cam: HERO,
})
await shot('04-rear-limestone-bronze-oak', {
  finish: { stone: 'limestone', frames: 'bronze', timber: 'oak', roof: 'light' }, tod: 0.67, cam: REAR,
})
await shot('05-pool-off-rear', { finish: { pool: false }, tod: 0.67, cam: REAR })
await shot('06-night-default', {
  finish: { stone: 'travertine', frames: 'black', timber: 'walnut', pool: true, poolLight: true },
  tod: 1.0, cam: REAR,
})
// UI shots: drawer open (Exterior), unified panel
await page.evaluate(() => window.__EP_SET_TOD(0.5))
await page.click('.ui-topbar button:has-text("Configure")')
await page.waitForTimeout(1200)
await page.click('.ui-sec-head:has-text("Exterior")')
await page.waitForTimeout(900)
await page.screenshot({ path: `${OUT}07-ui-drawer-exterior.png` })
await page.click('.ui-sec-head:has-text("Pool")')
await page.waitForTimeout(900)
await page.screenshot({ path: `${OUT}08-ui-drawer-pool.png` })
await page.click('.ui-sec-head:has-text("Settings")')
await page.waitForTimeout(1600)
await page.screenshot({ path: `${OUT}09-ui-drawer-settings.png` })

console.log(JSON.stringify(report, null, 2))
await browser.close()
