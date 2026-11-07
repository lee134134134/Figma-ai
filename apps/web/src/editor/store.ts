import { create } from 'zustand'
import type { DesignDoc } from '@figma-ai/shared'

export type Tool = 'select' | 'frame' | 'text' | 'rect' | 'ellipse' | 'image'
export type Saving = 'idle' | 'saving' | 'saved' | 'error'
export type PageMeta = { id: string; name: string }

export interface EditorState {
  projectId: string | null
  projectName: string
  doc: DesignDoc | null
  pages: PageMeta[]
  pageId: string | null
  selection: string[]
  viewport: { x: number; y: number; zoom: number }
  tool: Tool
  dirty: boolean
  saving: Saving
  past: DesignDoc[]
  future: DesignDoc[]
  modelModalOpen: boolean
  aiLoading: boolean
  set: (patch: Partial<EditorState> | ((s: EditorState) => Partial<EditorState>)) => void
  reset: () => void
}

const init = {
  projectId: null as string | null,
  projectName: '',
  doc: null as DesignDoc | null,
  pages: [] as PageMeta[],
  pageId: null as string | null,
  selection: [] as string[],
  viewport: { x: 60, y: 60, zoom: 0.5 },
  tool: 'select' as Tool,
  dirty: false,
  saving: 'idle' as Saving,
  past: [] as DesignDoc[],
  future: [] as DesignDoc[],
  modelModalOpen: false,
  aiLoading: false,
}

export const useEditor = create<EditorState>((set) => ({
  ...init,
  set: (patch) => set((s) => (typeof patch === 'function' ? patch(s) : patch)),
  reset: () => set({ ...init }),
}))
