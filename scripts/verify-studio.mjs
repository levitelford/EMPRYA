// Design Studio verification — the scene-graph edition. Everything runs
// through the real surfaces: canvas clicks at projected coordinates, a
// genuine gizmo drag with the mouse, panel inputs, document round-trips.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const URL = process.env.VERIFY_URL ?? 'http://localhost:5173/'
const OUT = new globalThis.URL('../renders/studio/', import.meta.url).pathname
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
  () => !!window.__EP_CONTROLS && !!window.__EP_STATE && !!window.__EP_STUDIO && !!window.__EP_DOC,
  null,
  { timeout: 60000 },
)
await page.waitForTimeout(4500)

const report = { consoleErrors }
const progBefore = await page.evaluate(() => window.__EP_STATE.gl.info.programs.length)

// ——— 1. The document IS the house ———
report.document = await page.evaluate(() => {
  const doc = window.__EP_DOC
  const nodes = doc.list()
  const meshes = []
  window.__EP_STATE.scene.traverse((o) => {
    if (o.name?.startsWith('node:')) meshes.push(o.name)
  })
  return {
    nodeCount: nodes.length,
    meshCount: meshes.length,
    categories: doc.categories(),
    serializedParses: (() => {
      const d = JSON.parse(doc.serialize())
      return d.version === 1 && d.nodes.length === nodes.length
    })(),
  }
})

// ——— 2. Enter studio; select the front pier by CANVAS click ———
await page.click('.ui-topbar button:has-text("Studio")')
await page.waitForTimeout(900)
await page.evaluate(() => {
  window.__EP_CONTROLS.setLookAt(-2.7, 4.5, 22, -2.7, 4.5, 1, false)
  window.__EP_SET_TOD(0.45)
})
await page.waitForTimeout(2200)
const pierPt = await page.evaluate(() => {
  const cam = window.__EP_STATE.camera
  const v = cam.position.clone().set(-2.7, 4.3, 2.16)
  v.project(cam)
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight }
})
await page.mouse.move(pierPt.x, pierPt.y)
await page.waitForTimeout(300)
report.hover = await page.evaluate(() => window.__EP_STUDIO.get().hoveredId)
await page.mouse.click(pierPt.x, pierPt.y)
await page.waitForTimeout(400)
report.canvasSelect = await page.evaluate(() => ({
  selectedId: window.__EP_STUDIO.get().selectedId,
  panelName: document.querySelector('.ui-studio-objname')?.textContent,
}))
await page.screenshot({ path: `${OUT}01-selected.png` })

// ——— 3. Move tool: gizmo appears; drag the X arrow with the mouse ———
await page.click('.ui-studio-tool:has-text("Move")')
await page.waitForTimeout(500)
const gizmo = await page.evaluate(() => {
  const g = window.__EP_STATE.scene.getObjectByName('studio-gizmo')
  return { present: !!g, visible: g?.visible ?? false }
})
const drag = await page.evaluate(() => {
  const node = window.__EP_DOC.get('front-pier')
  const cam = window.__EP_STATE.camera
  const g = window.__EP_STATE.scene.getObjectByName('studio-gizmo')
  const s = g.scale.x
  const tip = cam.position.clone().set(
    node.transform.position[0] + 0.55 * s,
    node.transform.position[1],
    node.transform.position[2],
  )
  tip.project(cam)
  return {
    start: [...node.transform.position],
    px: (tip.x * 0.5 + 0.5) * innerWidth,
    py: (-tip.y * 0.5 + 0.5) * innerHeight,
  }
})
report.gizmo = gizmo
const camBefore = await page.evaluate(() => window.__EP_STATE.camera.position.toArray())
await page.mouse.move(drag.px, drag.py)
await page.mouse.down()
await page.mouse.move(drag.px + 90, drag.py, { steps: 12 })
await page.waitForTimeout(200)
await page.screenshot({ path: `${OUT}02-dragging.png` })
await page.mouse.up()
await page.waitForTimeout(400)
report.drag = await page.evaluate(
  ([start, cb]) => {
    const p = window.__EP_DOC.get('front-pier').transform.position
    const mesh = window.__EP_STATE.scene.getObjectByName('node:front-pier')
    const cam = window.__EP_STATE.camera.position.toArray()
    const snapOk = Math.abs(p[0] / 0.05 - Math.round(p[0] / 0.05)) < 1e-6
    return {
      moved: [p[0] - start[0], p[1] - start[1], p[2] - start[2]].map((v) => Math.round(v * 1000) / 1000),
      xOnly: p[1] === start[1] && p[2] === start[2] && p[0] !== start[0],
      snapped: snapOk,
      meshFollows: Math.abs(mesh.position.x - p[0]) < 1e-6,
      cameraHeld: cam.every((v, i) => Math.abs(v - cb[i]) < 0.05),
      stillSelected: window.__EP_STUDIO.get().selectedId === 'front-pier',
    }
  },
  [drag.start, camBefore],
)

// ——— 3b. Keyboard shortcuts switch tools ———
await page.keyboard.press('e')
const toolE = await page.evaluate(() => window.__EP_STUDIO.get().tool)
await page.keyboard.press('r')
const toolR = await page.evaluate(() => window.__EP_STUDIO.get().tool)
await page.keyboard.press('w')
const toolW = await page.evaluate(() => window.__EP_STUDIO.get().tool)
report.shortcuts = { e: toolE, r: toolR, w: toolW, ok: toolE === 'rotate' && toolR === 'scale' && toolW === 'move' }

// ——— 3c. Rotate: drag the Z ring at 45° → euler Z only, 1° snap ———
await page.keyboard.press('e')
await page.waitForTimeout(400)
const ringPt = await page.evaluate(() => {
  const node = window.__EP_DOC.get('front-pier')
  const g = window.__EP_STATE.scene.getObjectByName('studio-gizmo')
  const s = g.scale.x
  const cam = window.__EP_STATE.camera
  const p = cam.position.clone().set(
    node.transform.position[0] + 0.742 * s,
    node.transform.position[1] + 0.742 * s,
    node.transform.position[2],
  )
  p.project(cam)
  return {
    x: (p.x * 0.5 + 0.5) * innerWidth,
    y: (-p.y * 0.5 + 0.5) * innerHeight,
    rot0: [...node.transform.rotation],
  }
})
await page.mouse.move(ringPt.x, ringPt.y)
await page.mouse.down()
await page.mouse.move(ringPt.x - 50, ringPt.y - 50, { steps: 10 })
await page.mouse.up()
await page.waitForTimeout(300)
report.rotate = await page.evaluate((rot0) => {
  const r = window.__EP_DOC.get('front-pier').transform.rotation
  const mesh = window.__EP_STATE.scene.getObjectByName('node:front-pier')
  const deg = (r[2] * 180) / Math.PI
  return {
    deltaZdeg: Math.round(deg * 100) / 100,
    zOnly: r[0] === rot0[0] && r[1] === rot0[1] && r[2] !== rot0[2],
    snapped1deg: Math.abs(deg - Math.round(deg)) < 1e-6,
    meshFollows: Math.abs(mesh.rotation.z - r[2]) < 1e-6,
  }
}, ringPt.rot0)

// ——— 3d. Scale: drag the X handle → size X only, 50 mm snap ———
await page.keyboard.press('r')
await page.waitForTimeout(400)
const scalePt = await page.evaluate(() => {
  const node = window.__EP_DOC.get('front-pier')
  const g = window.__EP_STATE.scene.getObjectByName('studio-gizmo')
  const s = g.scale.x
  const cam = window.__EP_STATE.camera
  const p = cam.position.clone().set(
    node.transform.position[0] + 0.7 * s,
    node.transform.position[1],
    node.transform.position[2],
  )
  p.project(cam)
  return {
    x: (p.x * 0.5 + 0.5) * innerWidth,
    y: (-p.y * 0.5 + 0.5) * innerHeight,
    scale0: [...node.transform.scale],
    pos0: [...node.transform.position],
  }
})
await page.mouse.move(scalePt.x, scalePt.y)
await page.mouse.down()
await page.mouse.move(scalePt.x + 70, scalePt.y, { steps: 10 })
await page.mouse.up()
await page.waitForTimeout(300)
report.scaleAxis = await page.evaluate(
  ([s0, p0]) => {
    const n = window.__EP_DOC.get('front-pier')
    const mesh = window.__EP_STATE.scene.getObjectByName('node:front-pier')
    const sx = n.transform.scale[0]
    return {
      grewX: Math.round((sx - s0[0]) * 1000) / 1000,
      xOnly: n.transform.scale[1] === s0[1] && n.transform.scale[2] === s0[2] && sx !== s0[0],
      snapped: Math.abs(sx / 0.05 - Math.round(sx / 0.05)) < 1e-6,
      positionHeld: n.transform.position.join() === p0.join(),
      meshFollows: Math.abs(mesh.scale.x - sx) < 1e-6,
    }
  },
  [scalePt.scale0, scalePt.pos0],
)

// ——— 3e. Uniform scale from the centre cube ———
const centerPt = await page.evaluate(() => {
  const node = window.__EP_DOC.get('front-pier')
  const cam = window.__EP_STATE.camera
  const p = cam.position.clone().set(...node.transform.position)
  p.project(cam)
  return {
    x: (p.x * 0.5 + 0.5) * innerWidth,
    y: (-p.y * 0.5 + 0.5) * innerHeight,
    scale0: [...node.transform.scale],
  }
})
await page.mouse.move(centerPt.x, centerPt.y)
await page.mouse.down()
await page.mouse.move(centerPt.x + 60, centerPt.y + 60, { steps: 10 })
await page.mouse.up()
await page.waitForTimeout(300)
report.scaleUniform = await page.evaluate((s0) => {
  const s = window.__EP_DOC.get('front-pier').transform.scale
  const ratios = s.map((v, i) => v / s0[i])
  const spread = Math.max(...ratios) - Math.min(...ratios)
  return {
    grew: ratios[0] > 1.01,
    proportional: spread < 0.02,
    ratio: Math.round(ratios[0] * 100) / 100,
  }
}, centerPt.scale0)

// ——— 3f. Move centre handle: free move on the view plane ———
await page.keyboard.press('w')
await page.waitForTimeout(400)
const beforePlane = await page.evaluate(() => [...window.__EP_DOC.get('front-pier').transform.position])
await page.mouse.move(centerPt.x, centerPt.y)
await page.mouse.down()
await page.mouse.move(centerPt.x + 45, centerPt.y - 35, { steps: 8 })
await page.mouse.up()
await page.waitForTimeout(300)
report.planeMove = await page.evaluate((p0) => {
  const p = window.__EP_DOC.get('front-pier').transform.position
  const deltas = p.map((v, i) => v - p0[i])
  const movedAxes = deltas.filter((d) => d !== 0).length
  // Deltas snap to 50 mm; the view plane is XY here, so Z must hold.
  const snapOk = deltas.every((d) => Math.abs(d / 0.05 - Math.round(d / 0.05)) < 1e-4)
  return { movedAxes, snapOk, zHeld: deltas[2] === 0, deltas: deltas.map((d) => Math.round(d * 1000) / 1000) }
}, beforePlane)
await page.evaluate(() => window.__EP_DOC.revert())
await page.evaluate(() => window.__EP_STUDIO.select('front-pier'))
await page.waitForTimeout(300)

// ——— 3g. Studio palette is neutral/blue (no warm accent) ———
report.palette = await page.evaluate(() => {
  const active = document.querySelector('.ui-studio-tool.active')
  const c = getComputedStyle(active).borderColor.match(/\d+/g)?.map(Number) ?? [0, 0, 0]
  return { activeBorder: c.slice(0, 3), blueDominant: c[2] > c[0] }
})

// ——— 4. Position field edit moves the node ———
const fieldMoved = await page.evaluate(() => {
  const before = window.__EP_DOC.get('front-pier').transform.position[1]
  return { before }
})
await page.fill('.ui-field input[aria-label="Position Y"]', '5.5')
await page.waitForTimeout(300)
report.fieldEdit = await page.evaluate(
  (before) => {
    const p = window.__EP_DOC.get('front-pier').transform.position
    const mesh = window.__EP_STATE.scene.getObjectByName('node:front-pier')
    return { before, now: p[1], meshFollows: Math.abs(mesh.position.y - p[1]) < 1e-6 }
  },
  fieldMoved.before,
)

// ——— 5. Library add → node exists, selected, move tool armed ———
await page.click('.ui-studio-libitem:has-text("Stone Wall")')
await page.waitForTimeout(400)
report.libraryAdd = await page.evaluate(() => {
  const s = window.__EP_STUDIO.get()
  const node = window.__EP_DOC.get(s.selectedId)
  const mesh = window.__EP_STATE.scene.getObjectByName(`node:${s.selectedId}`)
  return {
    id: s.selectedId,
    tool: s.tool,
    material: node?.material,
    meshExists: !!mesh,
    category: node?.category,
  }
})

// ——— 6. Delete key removes it; Revert restores the built-in house ———
const countBeforeDelete = await page.evaluate(() => window.__EP_DOC.list().length)
await page.keyboard.press('Delete')
await page.waitForTimeout(300)
report.deleteKey = await page.evaluate(
  (n) => ({ removed: window.__EP_DOC.list().length === n - 1 }),
  countBeforeDelete,
)
await page.click('.ui-studio-docbtn:has-text("Revert")')
await page.waitForTimeout(400)
report.revert = await page.evaluate(() => {
  const p = window.__EP_DOC.get('front-pier').transform.position
  return { pierRestored: p[0] === -2.7 && p[1] === 4.275 && p[2] === 1.23 }
})

// ——— 7. Outliner: categories expand, node click selects ———
await page.click('.ui-studio-cat:has-text("Structure & Roof")')
await page.waitForTimeout(300)
await page.click('.ui-studio-node:has-text("Front Pier")')
await page.waitForTimeout(300)
report.outliner = await page.evaluate(() => window.__EP_STUDIO.get().selectedId)
await page.keyboard.press('Escape')

// ——— 8. Pipeline discipline + exit ———
const progAfter = await page.evaluate(() => window.__EP_STATE.gl.info.programs.length)
report.programs = { before: progBefore, after: progAfter, stable: progBefore === progAfter }
report.fpsStudio = await page.evaluate(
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
await page.click('.ui-studio .ui-close')
await page.waitForTimeout(700)
await page.click('.ui-topbar button:has-text("Configure")')
await page.waitForTimeout(700)
report.configuratorStillWorks = await page.evaluate(() =>
  document.querySelector('.ui-drawer:not(.ui-studio)')?.classList.contains('open'),
)

console.log(JSON.stringify(report, null, 2))
await browser.close()
