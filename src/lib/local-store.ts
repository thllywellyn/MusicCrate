import type { WorkspaceState } from '../types';

const STORAGE_KEY = 'musiccrate-workspace-state-v1';
const LEGACY_STORAGE_KEY = 'musiccrate-demo-state-v1';

export function loadState(): WorkspaceState {
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored) as WorkspaceState;
  } catch {
    // Keep an empty in-memory workspace if browser storage is unavailable.
  }
  return { collections: [], tracks: [], crates: [] };
}
