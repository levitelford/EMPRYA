import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  PRESET_ORDER,
  flyToPreset,
  type PresetName,
} from '../configurator/cameraDirector'
import { daylight, phaseNameAt, DAYLIGHT_STOPS } from '../configurator/daylight'
import {
  finishes,
  FINISH_OPTIONS,
  type FinishSelection,
} from '../configurator/finishes'
import { metrics } from '../engine/metrics'
import { quality, type QualityTier } from '../engine/quality'
import { studio, useStudio } from '../studio/store'
import { StudioPanel } from './StudioPanel'
import { uiStore, useUiState } from './store'
import './ui.css'

/**
 * The configurator interface.
 *
 * Three surfaces, one system: the brand chip (top-left), the unified
 * control panel (bottom-centre — camera presets and time of day live
 * together as a single glass component), and the configurator drawer
 * (right — expandable sections for every current and future option).
 * Shared tokens, shared radii, shared easing; the scene is the hero and
 * the interface recedes.
 *
 * Every control writes into an engine store (camera director, daylight,
 * finishes) — the UI never talks to the scene graph directly, and no
 * selection causes a React re-render inside the canvas.
 */

function useFinishes(): FinishSelection {
  return useSyncExternalStore(finishes.subscribe, finishes.get, finishes.get)
}

function Brand() {
  return (
    <div className="ui-brand ui-enter-top">
      <span className="ui-brand-name">EMPRYA</span>
      <span className="ui-brand-sub">Flagship Residence</span>
    </div>
  )
}

// ————— Unified bottom control panel —————————————————————————————————————

function PresetRow() {
  const { preset } = useUiState()
  const onSelect = useCallback((name: PresetName) => {
    uiStore.setPreset(name)
    flyToPreset(name)
  }, [])

  return (
    <nav className="ui-dock" aria-label="Camera views">
      {PRESET_ORDER.map((name) => (
        <button
          key={name}
          type="button"
          className={preset === name ? 'active' : ''}
          onClick={() => onSelect(name)}
        >
          {name}
        </button>
      ))}
    </nav>
  )
}

function DaylightRow() {
  const target = useSyncExternalStore(
    daylight.subscribe.bind(daylight),
    daylight.getTarget,
    daylight.getTarget,
  )

  return (
    <div className="ui-daylight" aria-label="Time of day">
      <span className="ui-panel-label">Time of day</span>
      <div className="ui-daylight-track">
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={target}
          aria-label="Time of day"
          onChange={(e) => daylight.setTarget(Number(e.target.value))}
        />
        <div className="ui-daylight-stops">
          {DAYLIGHT_STOPS.map((s) => (
            <button
              key={s.name}
              type="button"
              title={s.name}
              aria-label={s.name}
              onClick={() => daylight.setTarget(s.t)}
            />
          ))}
        </div>
      </div>
      <span className="ui-daylight-phase">{phaseNameAt(target)}</span>
    </div>
  )
}

function ControlPanel() {
  const { drawerOpen } = useUiState()
  const { enabled: studioOn } = useStudio()
  return (
    <div className={`ui-panel ui-enter-bottom${drawerOpen || studioOn ? ' shifted' : ''}`}>
      <PresetRow />
      <div className="ui-panel-divider" />
      <DaylightRow />
    </div>
  )
}

// ————— Configurator drawer ——————————————————————————————————————————————

function Chevron() {
  return (
    <svg className="ui-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 3.5 L5 6.5 L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

interface SectionProps {
  title: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}

function Section({ title, open, onToggle, children }: SectionProps) {
  return (
    <section className={`ui-sec${open ? ' open' : ''}`}>
      <button type="button" className="ui-sec-head" onClick={onToggle} aria-expanded={open}>
        <span>{title}</span>
        <Chevron />
      </button>
      <div className="ui-sec-body">
        <div className="ui-sec-inner">{children}</div>
      </div>
    </section>
  )
}

interface OptionGroupProps<K extends keyof typeof FINISH_OPTIONS> {
  label: string
  group: K
  value: string
  onSelect: (id: string) => void
}

function OptionGroup<K extends keyof typeof FINISH_OPTIONS>({
  label,
  group,
  value,
  onSelect,
}: OptionGroupProps<K>) {
  const options = FINISH_OPTIONS[group]
  return (
    <div className="ui-opt-group">
      <span className="ui-panel-label">{label}</span>
      <div className="ui-opt-row" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            className={`ui-opt${value === o.id ? ' active' : ''}`}
            onClick={() => onSelect(o.id)}
          >
            {o.swatch ? (
              <span className="ui-swatch" style={{ background: o.swatch }} />
            ) : (
              <span className="ui-swatch none" />
            )}
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function ExteriorSection() {
  const sel = useFinishes()
  return (
    <>
      <OptionGroup label="Stone" group="stone" value={sel.stone}
        onSelect={(id) => finishes.set({ stone: id as FinishSelection['stone'] })} />
      <OptionGroup label="Frames" group="frames" value={sel.frames}
        onSelect={(id) => finishes.set({ frames: id as FinishSelection['frames'] })} />
      <OptionGroup label="Timber" group="timber" value={sel.timber}
        onSelect={(id) => finishes.set({ timber: id as FinishSelection['timber'] })} />
      <OptionGroup label="Roof" group="roof" value={sel.roof}
        onSelect={(id) => finishes.set({ roof: id as FinishSelection['roof'] })} />
    </>
  )
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className={`ui-row${disabled ? ' disabled' : ''}`}>
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`ui-switch${checked ? ' on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="ui-switch-knob" />
      </button>
    </div>
  )
}

function PlaceholderRow({ label }: { label: string }) {
  return (
    <div className="ui-row disabled">
      <span>{label}</span>
      <span className="ui-soon">Soon</span>
    </div>
  )
}

function PoolSection() {
  const sel = useFinishes()
  return (
    <>
      <Toggle label="Pool" checked={sel.pool}
        onChange={(v) => finishes.set({ pool: v })} />
      <Toggle label="Pool Lighting" checked={sel.poolLight} disabled={!sel.pool}
        onChange={(v) => finishes.set({ poolLight: v })} />
      <PlaceholderRow label="Hot Tub Integration" />
      <PlaceholderRow label="Pool House" />
    </>
  )
}

const INTERIOR_ITEMS = ['Kitchen', 'Flooring', 'Bathrooms', 'Fireplace']
const LANDSCAPING_ITEMS = ['Garden Style', 'Driveway', 'Lighting', 'Outdoor Kitchen', 'Trees']
const GARAGE_ITEMS = ['Double Garage', 'Triple Garage', 'Detached Garage']

function PlaceholderSection({ items }: { items: string[] }) {
  return (
    <>
      {items.map((label) => (
        <PlaceholderRow key={label} label={label} />
      ))}
    </>
  )
}

const QUALITY_TIERS: QualityTier[] = ['low', 'medium', 'high']

function SettingsSection({ active }: { active: boolean }) {
  const [snap, setSnap] = useState({
    fps: 0, frameMs: 0, gpuMs: null as number | null, gpuOk: false, dpr: 1,
  })

  // Poll the metrics probe at 4 Hz while the section is open — no
  // per-frame renders, no GPU timer queries while it's closed.
  useEffect(() => {
    if (!active) return
    metrics.enabled = true
    const id = window.setInterval(() => {
      setSnap({
        fps: metrics.fps,
        frameMs: metrics.frameMs,
        gpuMs: metrics.gpuMs,
        gpuOk: metrics.gpuSupported && metrics.gpuReliable,
        dpr: metrics.dpr,
      })
    }, 250)
    return () => {
      metrics.enabled = false
      window.clearInterval(id)
    }
  }, [active])

  const setTier = (tier: QualityTier) => {
    if (tier === quality.tier) return
    // Quality changes shadow/MSAA/AO budgets baked in at load — a clean
    // reload, carrying the current time of day across.
    const url = new URL(window.location.href)
    url.searchParams.set('quality', tier)
    url.searchParams.set('tod', daylight.target.toFixed(3))
    window.location.assign(url.toString())
  }

  const scale = Math.round((snap.dpr / metrics.dprCap) * 100)
  return (
    <>
      <div className="ui-row">
        <span>FPS</span>
        <span className="ui-metric">{snap.fps > 0 ? Math.round(snap.fps) : '—'}</span>
      </div>
      <div className="ui-row">
        <span>{snap.gpuOk ? 'GPU Frame Time' : 'Frame Time (CPU)'}</span>
        <span className="ui-metric">
          {snap.gpuOk
            ? snap.gpuMs !== null ? `${snap.gpuMs.toFixed(2)} ms` : '…'
            : snap.frameMs > 0 ? `${snap.frameMs.toFixed(2)} ms` : '—'}
        </span>
      </div>
      <div className="ui-row">
        <span>Resolution Scale</span>
        <span className="ui-metric">{snap.dpr > 0 ? `${snap.dpr.toFixed(2)}× · ${scale}%` : '—'}</span>
      </div>
      <div className="ui-opt-group">
        <span className="ui-panel-label">Quality Preset</span>
        <div className="ui-opt-row" role="radiogroup" aria-label="Quality preset">
          {QUALITY_TIERS.map((tier) => (
            <button
              key={tier}
              type="button"
              role="radio"
              aria-checked={quality.tier === tier}
              className={`ui-opt${quality.tier === tier ? ' active' : ''}`}
              onClick={() => setTier(tier)}
            >
              <span>{tier[0].toUpperCase() + tier.slice(1)}</span>
            </button>
          ))}
        </div>
        <span className="ui-hint">Changing quality reloads the scene.</span>
      </div>
    </>
  )
}

/** Bodies stay mounted so the accordion's close animation never collapses
 *  over emptied content; Settings gates its polling on `open`. */
const SECTIONS: { id: string; title: string; body: (open: boolean) => React.ReactNode }[] = [
  { id: 'exterior', title: 'Exterior', body: () => <ExteriorSection /> },
  { id: 'interior', title: 'Interior', body: () => <PlaceholderSection items={INTERIOR_ITEMS} /> },
  { id: 'landscaping', title: 'Landscaping', body: () => <PlaceholderSection items={LANDSCAPING_ITEMS} /> },
  { id: 'garage', title: 'Garage', body: () => <PlaceholderSection items={GARAGE_ITEMS} /> },
  { id: 'pool', title: 'Pool', body: () => <PoolSection /> },
  { id: 'settings', title: 'Settings', body: (open) => <SettingsSection active={open} /> },
]

function Drawer() {
  const { drawerOpen } = useUiState()
  const [openSection, setOpenSection] = useState<string | null>('exterior')

  return (
    <aside className={`ui-drawer${drawerOpen ? ' open' : ''}`} aria-label="Configurator" aria-hidden={!drawerOpen}>
      <header className="ui-drawer-head">
        <div>
          <span className="ui-drawer-title">Configure</span>
          <span className="ui-drawer-sub">Flagship Residence</span>
        </div>
        <button
          type="button"
          className="ui-close"
          aria-label="Close configurator"
          tabIndex={drawerOpen ? 0 : -1}
          onClick={() => uiStore.setDrawer(false)}
        >
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
            <path d="M2 2 L9 9 M9 2 L2 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="ui-drawer-scroll">
        {SECTIONS.map(({ id, title, body }) => (
          <Section
            key={id}
            title={title}
            open={openSection === id}
            onToggle={() => setOpenSection(openSection === id ? null : id)}
          >
            {body(openSection === id && drawerOpen)}
          </Section>
        ))}
      </div>
    </aside>
  )
}

/** Top-right chrome: the customer Configure entry and the internal
 *  Design Studio entry. Opening one closes the other — they share the
 *  right-hand panel slot. Both hide while a panel is open (each panel
 *  carries its own close). */
function TopBar() {
  const { drawerOpen } = useUiState()
  const { enabled: studioOn } = useStudio()
  const hidden = drawerOpen || studioOn
  return (
    <div className={`ui-topbar ui-enter-top${hidden ? ' hidden' : ''}`}>
      <button
        type="button"
        aria-label="Enter Design Studio"
        className="ui-topbtn"
        onClick={() => {
          uiStore.setDrawer(false)
          studio.setEnabled(true)
        }}
        tabIndex={hidden ? -1 : 0}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
          <path d="M6.5 1 L12 3.8 L12 9.2 L6.5 12 L1 9.2 L1 3.8 Z M1 3.8 L6.5 6.6 L12 3.8 M6.5 6.6 L6.5 12"
            fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
        </svg>
        <span>Studio</span>
      </button>
      <button
        type="button"
        aria-label="Open configurator"
        className="ui-topbtn"
        onClick={() => {
          studio.setEnabled(false)
          uiStore.setDrawer(true)
        }}
        tabIndex={hidden ? -1 : 0}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
          <path d="M1 3.5 h11 M1 9.5 h11" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="8.5" cy="3.5" r="1.8" fill="var(--ui-bg, #101114)" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="4.5" cy="9.5" r="1.8" fill="var(--ui-bg, #101114)" stroke="currentColor" strokeWidth="1.3" />
        </svg>
        <span>Configure</span>
      </button>
    </div>
  )
}

export function ConfiguratorUI() {
  return (
    <>
      <div className="ui-veil" />
      <div className="ui-layer">
        <Brand />
        <TopBar />
        <ControlPanel />
        <Drawer />
        <StudioPanel />
      </div>
    </>
  )
}
