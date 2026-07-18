import { useSyncExternalStore } from 'react'

/**
 * Design Studio UI state — enabled flag, active tool, hover/selection.
 * The same tiny-external-store pattern as the ui/daylight/finish stores.
 *
 * Selection refers to DOCUMENT node ids (see document.ts) — the document
 * is the single source of truth for what exists; this store only tracks
 * what the user is doing to it.
 */

export type StudioTool = 'select' | 'move' | 'rotate' | 'scale'

interface StudioState {
  enabled: boolean
  tool: StudioTool
  hoveredId: string | null
  selectedId: string | null
  /** True while a gizmo drag is in progress (suppresses hover/click). */
  dragging: boolean
}

let state: StudioState = {
  enabled: false,
  tool: 'select',
  hoveredId: null,
  selectedId: null,
  dragging: false,
}

/** Clicks that end a drag can still fire pointer-missed; ignore briefly. */
let dragEndedAt = 0

const listeners = new Set<() => void>()

function emit(next: Partial<StudioState>) {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

export const studio = {
  get(): StudioState {
    return state
  },
  setEnabled(enabled: boolean) {
    if (state.enabled === enabled) return
    emit(enabled ? { enabled } : { enabled, hoveredId: null, selectedId: null, dragging: false })
  },
  setTool(tool: StudioTool) {
    if (state.tool === tool) return
    emit({ tool })
  },
  setHovered(hoveredId: string | null) {
    if (state.hoveredId === hoveredId || state.dragging) return
    emit({ hoveredId })
  },
  select(selectedId: string | null) {
    if (state.selectedId === selectedId) return
    emit({ selectedId })
  },
  setDragging(dragging: boolean) {
    if (state.dragging === dragging) return
    if (!dragging) dragEndedAt = performance.now()
    emit({ dragging })
  },
  subscribe(l: () => void): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export function useStudio(): StudioState {
  return useSyncExternalStore(studio.subscribe, studio.get, studio.get)
}

/** Canvas-level pointer-miss handler: clicking empty space clears the
 * selection (Blender behaviour) — unless a gizmo drag just ended there. */
export function studioPointerMissed(): void {
  if (!state.enabled || state.selectedId === null) return
  if (state.dragging || performance.now() - dragEndedAt < 200) return
  studio.select(null)
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__EP_STUDIO = studio
}
