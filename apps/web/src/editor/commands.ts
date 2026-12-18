import type { DesignDoc, DesignNode } from '@runui-ai/shared'
import { cloneNode, findNode, findParentOf } from '@runui-ai/shared'
import { useEditor } from './store'

const MAX = 60

function pushHistory(doc: DesignDoc) {
  const { past } = useEditor.getState()
  const next = [...past, structuredClone(doc)]
  if (next.length > MAX) next.shift()
  useEditor.setState({ past: next, future: [] })
}

export function commit(mutator: (doc: DesignDoc) => void) {
  const { doc } = useEditor.getState()
  if (!doc) return
  pushHistory(doc)
  const next = structuredClone(doc)
  mutator(next)
  useEditor.setState({ doc: next, dirty: true })
}

export function snapshot() {
  const { doc } = useEditor.getState()
  if (doc) pushHistory(doc)
}

export function mutateLive(mutator: (doc: DesignDoc) => void) {
  const { doc } = useEditor.getState()
  if (!doc) return
  const next = structuredClone(doc)
  mutator(next)
  useEditor.setState({ doc: next, dirty: true })
}

export function setDoc(doc: DesignDoc, opts?: { keepHistory?: boolean }) {
  if (!opts?.keepHistory) useEditor.setState({ past: [], future: [] })
  useEditor.setState({ doc, dirty: false })
}

export function undo() {
  const { past, doc, future, selection } = useEditor.getState()
  if (!past.length || !doc) return
  const prev = past[past.length - 1]
  const newPast = past.slice(0, -1)
  const sel = selection.filter((id) => !!findNode(prev.nodes, id))
  useEditor.setState({ doc: prev, past: newPast, future: [doc, ...future], dirty: true, selection: sel })
}

export function redo() {
  const { past, doc, future, selection } = useEditor.getState()
  if (!future.length || !doc) return
  const next = future[0]
  const sel = selection.filter((id) => !!findNode(next.nodes, id))
  useEditor.setState({ doc: next, past: [...past, doc], future: future.slice(1), dirty: true, selection: sel })
}

export function updateNode(id: string, patch: Partial<DesignNode>) {
  commit((d) => {
    const n = findNode(d.nodes, id)
    if (n && !n.locked) Object.assign(n, patch)
  })
}

export function updateNodeMeta(id: string, patch: Partial<DesignNode>) {
  commit((d) => {
    const n = findNode(d.nodes, id)
    if (n) Object.assign(n, patch)
  })
}

export function addNode(node: DesignNode, parentId?: string | null) {
  commit((d) => {
    if (parentId) {
      const p = findNode(d.nodes, parentId)
      if (p && p.type === 'frame') { p.children = p.children || []; p.children.push(node); return }
    }
    d.nodes.push(node)
  })
  useEditor.setState({ selection: [node.id], tool: 'select' })
}

export function removeSelected() {
  const { selection } = useEditor.getState()
  if (!selection.length) return
  commit((d) => {
    const rm = (nodes: DesignNode[]) => {
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (selection.includes(nodes[i].id)) nodes.splice(i, 1)
        else if (nodes[i].children) rm(nodes[i].children!)
      }
    }
    rm(d.nodes)
  })
  useEditor.setState({ selection: [] })
}

let clipboard: DesignNode[] = []

export function copySelected() {
  const { selection, doc } = useEditor.getState()
  if (!doc || !selection.length) return
  clipboard = selection.map((id) => findNode(doc.nodes, id)).filter(Boolean).map((n) => structuredClone(n!))
}

export function pasteClipboard() {
  if (!clipboard.length) return
  const newIds: string[] = []
  commit((d) => {
    for (const src of clipboard) {
      const copy = cloneNode(src)
      copy.x += 24; copy.y += 24
      d.nodes.push(copy)
      newIds.push(copy.id)
    }
  })
  if (newIds.length) useEditor.setState({ selection: newIds })
}

export function duplicateSelected() {
  copySelected(); pasteClipboard()
}

export function reorderSelected(dir: 'forward' | 'back' | 'front' | 'bottom') {
  const { selection, doc } = useEditor.getState()
  if (!doc || selection.length !== 1) return
  commit((d) => {
    const hit = findParentOf(d.nodes, selection[0])
    if (!hit) return
    const arr = hit.parent ? (hit.parent.children = hit.parent.children || []) : d.nodes
    const [node] = arr.splice(hit.index, 1)
    let idx = hit.index
    if (dir === 'forward') idx = Math.min(arr.length, hit.index + 1)
    else if (dir === 'back') idx = Math.max(0, hit.index - 1)
    else if (dir === 'front') idx = arr.length
    else idx = 0
    arr.splice(idx, 0, node)
  })
}

export function nudgeSelected(dx: number, dy: number) {
  const { selection, doc } = useEditor.getState()
  if (!doc || !selection.length) return
  const movable = selection.filter((id) => {
    const n = findNode(doc.nodes, id)
    return !!n && !n.locked
  })
  if (!movable.length) return
  commit((d) => {
    for (const id of movable) {
      const n = findNode(d.nodes, id)
      if (!n || n.locked) continue
      n.x = Math.round(n.x + dx)
      n.y = Math.round(n.y + dy)
    }
  })
}
