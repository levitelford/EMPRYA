import { useSyncExternalStore } from 'react'
import type { PresetName } from '../configurator/cameraDirector'

/**
 * UI state — tiny external store (same pattern as the engine's debug and
 * daylight stores; no state library needed at this scale). React reads via
 * useUiState; imperative code (camera events) writes directly.
 */

interface UiState {
  preset: PresetName | null
  /** The right-side configurator drawer. */
  drawerOpen: boolean
}

let state: UiState = { preset: null, drawerOpen: false }
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export const uiStore = {
  get(): UiState {
    return state
  },
  setPreset(preset: PresetName | null) {
    if (state.preset === preset) return
    state = { ...state, preset }
    emit()
  },
  setDrawer(drawerOpen: boolean) {
    if (state.drawerOpen === drawerOpen) return
    state = { ...state, drawerOpen }
    emit()
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export function useUiState(): UiState {
  return useSyncExternalStore(uiStore.subscribe, uiStore.get, uiStore.get)
}
