import { useEffect, useRef, useState } from 'react'
import { studio, useStudio, type StudioTool } from '../studio/store'
import { sceneDocument, useDocumentRevision, type SceneNode } from '../studio/document'
import { CATALOG, placeFromCatalog } from '../studio/catalog'
import { MATERIAL_LABELS } from '../scene/house/materialRegistry'

/**
 * The Design Studio panel — the authoring surface over the scene
 * document. Outliner and properties render purely from the document; the
 * tool rail drives the gizmo; the library stamps new nodes; the document
 * section round-trips JSON. Everything the panel does is a document
 * mutation — the same API future tools (rotate, scale, drag-placement)
 * will use.
 */

const TOOLS: { id: StudioTool; label: string; kbd: string | null; icon: React.ReactNode }[] = [
  {
    id: 'select', label: 'Select', kbd: null,
    icon: (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M3 1.5 L11 7.2 L7.4 7.9 L9.2 11.9 L7.6 12.6 L5.8 8.6 L3 10.8 Z"
          fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'move', label: 'Move', kbd: 'W',
    icon: (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M7 1 L7 13 M1 7 L13 7 M7 1 L5 3 M7 1 L9 3 M7 13 L5 11 M7 13 L9 11 M1 7 L3 5 M1 7 L3 9 M13 7 L11 5 M13 7 L11 9"
          fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'rotate', label: 'Rotate', kbd: 'E',
    icon: (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M11.6 7 A4.6 4.6 0 1 1 7 2.4 M7 2.4 L9.2 1.2 M7 2.4 L8.4 4.4"
          fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'scale', label: 'Scale', kbd: 'R',
    icon: (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <rect x="1.5" y="6.5" width="6" height="6" fill="none" stroke="currentColor" strokeWidth="1.1" />
        <path d="M8 6 L12.5 1.5 M12.5 1.5 L9.5 1.5 M12.5 1.5 L12.5 4.5"
          fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    ),
  },
]

function num(v: number): string {
  return (Math.round(v * 1000) / 1000).toFixed(2)
}

// ————— Outliner ————————————————————————————————————————————————————————

function Outliner() {
  useDocumentRevision()
  const { selectedId, hoveredId } = useStudio()
  const [open, setOpen] = useState<string | null>(null)
  const categories = sceneDocument.categories()
  const nodes = sceneDocument.list()
  const selectedCategory = sceneDocument.get(selectedId)?.category ?? null

  return (
    <div className="ui-studio-outliner">
      {categories.map((cat) => {
        const catNodes = nodes.filter((n) => n.category === cat)
        const expanded = open === cat || selectedCategory === cat
        return (
          <div key={cat}>
            <button
              type="button"
              className={`ui-studio-cat${expanded ? ' open' : ''}`}
              onClick={() => setOpen(expanded ? null : cat)}
              aria-expanded={expanded}
            >
              <svg className="ui-chevron" width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M3.5 2 L6.5 5 L3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{cat}</span>
              <span className="ui-studio-count">{catNodes.length}</span>
            </button>
            {expanded &&
              catNodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={`ui-studio-node${selectedId === n.id ? ' selected' : ''}${hoveredId === n.id ? ' hovered' : ''}`}
                  onClick={() => studio.select(selectedId === n.id ? null : n.id)}
                  onPointerEnter={() => studio.setHovered(n.id)}
                  onPointerLeave={() => studio.setHovered(null)}
                >
                  <span>{n.name}</span>
                </button>
              ))}
          </div>
        )
      })}
    </div>
  )
}

// ————— Properties ——————————————————————————————————————————————————————

const AXIS_LABELS = ['X', 'Y', 'Z'] as const

/** One editable transform channel: three number fields writing through a
 * document setter. Position/rotation/size all share this — as will any
 * future vector property. */
function TripleField({
  label,
  values,
  step,
  onCommit,
}: {
  label: string
  values: [number, number, number]
  step: number
  onCommit: (next: [number, number, number]) => void
}) {
  return (
    <div className="ui-studio-prop">
      <span className="ui-panel-label">{label}</span>
      <div className="ui-studio-triple">
        {AXIS_LABELS.map((axis, i) => (
          <span key={axis} className="ui-field">
            <span className="ui-field-axis">{axis}</span>
            <input
              type="number"
              step={step}
              value={num(values[i])}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (!Number.isFinite(v)) return
                const next = [...values] as [number, number, number]
                next[i] = v
                onCommit(next)
              }}
              aria-label={`${label} ${axis}`}
            />
          </span>
        ))}
      </div>
    </div>
  )
}

const RAD = Math.PI / 180

function Properties({ node }: { node: SceneNode }) {
  return (
    <>
      <div className="ui-studio-objhead">
        <span className="ui-studio-typechip">{MATERIAL_LABELS[node.material]}</span>
        <span className="ui-studio-objname">{node.name}</span>
        <span className="ui-studio-objid">{node.id}</span>
      </div>

      <TripleField
        label="Position"
        values={node.transform.position}
        step={0.05}
        onCommit={(v) => sceneDocument.setPosition(node.id, v)}
      />
      <TripleField
        label="Rotation"
        values={node.transform.rotation.map((v) => v / RAD) as [number, number, number]}
        step={1}
        onCommit={(v) => sceneDocument.setRotation(node.id, v.map((d) => d * RAD) as [number, number, number])}
      />
      <TripleField
        label="Size"
        values={node.transform.scale}
        step={0.05}
        onCommit={(v) => sceneDocument.setScale(node.id, v)}
      />
      <div className="ui-studio-prop">
        <span className="ui-panel-label">Material</span>
        <select className="ui-field" disabled value={node.material} onChange={() => {}}>
          {Object.entries(MATERIAL_LABELS).map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </div>

      {Object.keys(node.metadata).length > 0 && (
        <div className="ui-studio-meta">
          {Object.entries(node.metadata).map(([k, v]) => (
            <div key={k} className="ui-row ui-studio-metarow">
              <span>{k}</span>
              <span className="ui-metric">{String(v)}</span>
            </div>
          ))}
        </div>
      )}
      <span className="ui-hint">
        W move · E rotate · R scale — drag the gizmo or edit fields
        directly. Snap: 50 mm / 1°; hold Shift for the 300 mm module / 15°.
        Delete removes the object.
      </span>
    </>
  )
}

// ————— Library + document actions ——————————————————————————————————————

function Library() {
  return (
    <div className="ui-studio-lib">
      {CATALOG.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className="ui-studio-libitem"
          onClick={() => {
            const node = placeFromCatalog(entry)
            studio.select(node.id)
            studio.setTool('move')
          }}
        >
          <span className="ui-studio-libname">{entry.label}</span>
          <span className="ui-studio-libsize">
            {entry.size.map((v) => v.toFixed(2).replace(/\.?0+$/, '')).join(' × ')} m
          </span>
        </button>
      ))}
    </div>
  )
}

function DocumentActions() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)

  const exportDoc = () => {
    const blob = new Blob([sceneDocument.serialize()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${sceneDocument.name.toLowerCase().replace(/\s+/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const importDoc = async (file: File) => {
    try {
      sceneDocument.load(await file.text())
      studio.select(null)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed')
    }
  }

  return (
    <>
      <div className="ui-studio-docactions">
        <button type="button" className="ui-studio-docbtn" onClick={exportDoc}>
          Export
        </button>
        <button type="button" className="ui-studio-docbtn" onClick={() => fileRef.current?.click()}>
          Import
        </button>
        <button
          type="button"
          className="ui-studio-docbtn"
          onClick={() => {
            sceneDocument.revert()
            studio.select(null)
          }}
        >
          Revert
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void importDoc(f)
          e.target.value = ''
        }}
      />
      {error && <span className="ui-hint ui-studio-error">{error}</span>}
    </>
  )
}

// ————— Panel ———————————————————————————————————————————————————————————

export function StudioPanel() {
  const { enabled, tool, selectedId } = useStudio()
  useDocumentRevision()
  const selected = sceneDocument.get(selectedId)

  // Editor keys (never while typing in a field, never with modifiers):
  // W/E/R switch tools, Esc clears selection, Delete removes the node.
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'w') studio.setTool('move')
      if (k === 'e') studio.setTool('rotate')
      if (k === 'r') studio.setTool('scale')
      if (e.key === 'Escape') studio.select(null)
      if ((e.key === 'Delete' || e.key === 'Backspace') && studio.get().selectedId) {
        sceneDocument.removeNode(studio.get().selectedId as string)
        studio.select(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])

  return (
    <aside
      className={`ui-drawer ui-studio${enabled ? ' open' : ''}`}
      aria-label="Design Studio"
      aria-hidden={!enabled}
    >
      <header className="ui-drawer-head">
        <div>
          <span className="ui-drawer-title">Design Studio</span>
          <span className="ui-drawer-sub">{sceneDocument.name} · Internal</span>
        </div>
        <button
          type="button"
          className="ui-close"
          aria-label="Exit Design Studio"
          tabIndex={enabled ? 0 : -1}
          onClick={() => studio.setEnabled(false)}
        >
          <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
            <path d="M2 2 L9 9 M9 2 L2 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="ui-drawer-scroll">
        <section className="ui-studio-sec">
          <span className="ui-panel-label">Tools</span>
          <div className="ui-studio-toolrail" role="toolbar" aria-label="Studio tools">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.kbd ? `${t.label} (${t.kbd})` : t.label}
                aria-label={t.label}
                aria-pressed={tool === t.id}
                className={`ui-studio-tool${tool === t.id ? ' active' : ''}`}
                onClick={() => studio.setTool(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.kbd && <kbd className="ui-studio-kbd">{t.kbd}</kbd>}
              </button>
            ))}
          </div>
        </section>

        <section className="ui-studio-sec">
          <span className="ui-panel-label">Properties</span>
          {selected ? (
            <Properties node={selected} />
          ) : (
            <span className="ui-hint">
              Nothing selected — hover the scene to highlight objects, click
              to select. Esc clears the selection.
            </span>
          )}
        </section>

        <section className="ui-studio-sec">
          <span className="ui-panel-label">Scene · {sceneDocument.list().length} objects</span>
          <Outliner />
        </section>

        <section className="ui-studio-sec">
          <span className="ui-panel-label">Library</span>
          <Library />
        </section>

        <section className="ui-studio-sec">
          <span className="ui-panel-label">Document</span>
          <DocumentActions />
        </section>
      </div>
    </aside>
  )
}
