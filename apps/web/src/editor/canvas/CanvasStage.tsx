import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { DesignNode } from '@runui-ai/shared'
import { computePosition, computeStyle, createNode, findNode } from '@runui-ai/shared'
import { useEditor } from '../store'
import { addNode, mutateLive, snapshot, updateNodeMeta } from '../commands'
import { clamp, screenToWorld, worldBounds } from '../geom'
import { NodeView } from './NodeView'
import { SelectionLayer } from './SelectionLayer'
import { collectTargets, selectionBounds, snapMove } from './guides'
import type { GuideLine, Rect } from './guides'

type Drag =
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'move'; ids: string[]; start: { x: number; y: number }; origins: Record<string, { x: number; y: number }>; bounds: Rect; targets: Rect[] }
  | { kind: 'resize'; id: string; handle: string; startW: { x: number; y: number }; box: { x: number; y: number; w: number; h: number }; poff: { x: number; y: number } }
  | { kind: 'draw'; tool: string; startW: { x: number; y: number }; src?: string }

export function CanvasStage() {
  const { doc, viewport, tool, selection, set } = useEditor()
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [space, setSpace] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [guides, setGuides] = useState<GuideLine[]>([])

  const toWorld = useCallback((e: { clientX: number; clientY: number }) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return { x: 0, y: 0 }
    return screenToWorld(e.clientX, e.clientY, r, useEditor.getState().viewport)
  }, [])

  useEffect(() => {
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !editing) { e.preventDefault(); setSpace(true) } }
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') setSpace(false) }
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku)
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku) }
  }, [editing])

  if (!doc) return <div className="canvas-empty">加载中…</div>

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    const vp = useEditor.getState().viewport
    if (e.ctrlKey || e.metaKey) {
      const r = ref.current!.getBoundingClientRect()
      const px = e.clientX - r.left, py = e.clientY - r.top
      const f = e.deltaY < 0 ? 1.1 : 1 / 1.1
      const nz = clamp(vp.zoom * f, 0.05, 8)
      set({ viewport: { x: px - (px - vp.x) * (nz / vp.zoom), y: py - (py - vp.y) * (nz / vp.zoom), zoom: nz } })
    } else {
      set({ viewport: { ...vp, x: vp.x - e.deltaX, y: vp.y - e.deltaY } })
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (editing) return
    const target = e.target as HTMLElement
    const handle = target.dataset.handle
    const nodeId = target.closest('[data-node-id]')?.getAttribute('data-node-id') || null
    const w = toWorld(e)
    if (e.button === 1 || space) {
      const vp = useEditor.getState().viewport
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: vp.x, oy: vp.y }
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); return
    }
    if (handle && selection.length === 1) {
      const id = selection[0]
      const b = worldBounds(doc.nodes, id); const n = findNode(doc.nodes, id)
      if (!b || !n || n.locked) return
      snapshot()
      drag.current = { kind: 'resize', id, handle, startW: w, box: b, poff: { x: b.x - n.x, y: b.y - n.y } }
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); return
    }
    if (tool !== 'select') {
      if (tool === 'image') {
        const src = window.prompt('图片 URL（留空可稍后在属性面板上传）') || ''
        drag.current = { kind: 'draw', tool, startW: w, src }
      } else drag.current = { kind: 'draw', tool, startW: w }
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); return
    }
    if (nodeId) {
      let sel = selection
      if (e.shiftKey) sel = selection.includes(nodeId) ? selection.filter((x) => x !== nodeId) : [...selection, nodeId]
      else if (!selection.includes(nodeId)) sel = [nodeId]
      set({ selection: sel })
      const movable = sel.filter((id) => { const n = findNode(doc.nodes, id); return n && !n.locked })
      if (movable.length) {
        snapshot()
        const origins: Record<string, { x: number; y: number }> = {}
        movable.forEach((id) => { const n = findNode(doc.nodes, id)!; origins[id] = { x: n.x, y: n.y } })
        const bounds = selectionBounds(doc.nodes, movable) || { x: 0, y: 0, w: 0, h: 0 }
        const targets = collectTargets(doc.nodes, movable, doc.width, doc.height)
        drag.current = { kind: 'move', ids: movable, start: w, origins, bounds, targets }
      }
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } else {
      set({ selection: [] })
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return
    if (d.kind === 'pan') { set({ viewport: { ...useEditor.getState().viewport, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy } }); return }
    const w = toWorld(e)
    if (d.kind === 'move') {
      const rawDx = w.x - d.start.x
      const rawDy = w.y - d.start.y
      const proposed = { x: d.bounds.x + rawDx, y: d.bounds.y + rawDy, w: d.bounds.w, h: d.bounds.h }
      const moved = Math.hypot(rawDx, rawDy) > 1
      const zoom = useEditor.getState().viewport.zoom
      const snap = (!moved || e.metaKey || e.ctrlKey) ? { dx: 0, dy: 0, guides: [] as GuideLine[] } : snapMove(proposed, d.targets, 5 / zoom)
      const dx = rawDx + snap.dx
      const dy = rawDy + snap.dy
      setGuides(snap.guides)
      mutateLive((doc2) => { d.ids.forEach((id) => { const n = findNode(doc2.nodes, id); if (n) { n.x = Math.round(d.origins[id].x + dx); n.y = Math.round(d.origins[id].y + dy) } }) })
    } else if (d.kind === 'resize') {
      const dx = w.x - d.startW.x, dy = w.y - d.startW.y
      let { x, y, w: bw, h: bh } = d.box
      const h = d.handle
      if (h.includes('e')) bw += dx; if (h.includes('s')) bh += dy
      if (h.includes('w')) { x += dx; bw -= dx } if (h.includes('n')) { y += dy; bh -= dy }
      if (e.shiftKey && d.box.w && d.box.h) { const r = d.box.w / d.box.h; if (Math.abs(bw - d.box.w) > Math.abs(bh - d.box.h)) bh = bw / r; else bw = bh * r }
      if (bw < 12) { if (h.includes('w')) x = x + bw - 12; bw = 12 }
      if (bh < 12) { if (h.includes('n')) y = y + bh - 12; bh = 12 }
      mutateLive((doc2) => { const n = findNode(doc2.nodes, d.id); if (n) { n.x = Math.round(x - d.poff.x); n.y = Math.round(y - d.poff.y); n.width = Math.round(bw); n.height = Math.round(bh) } })
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) { return }
    if (d.kind === 'draw') {
      const w = toWorld(e)
      const x = Math.min(d.startW.x, w.x), y = Math.min(d.startW.y, w.y)
      const ww = Math.max(8, Math.abs(w.x - d.startW.x)), hh = Math.max(8, Math.abs(w.y - d.startW.y))
      const patch: Partial<DesignNode> = d.tool === 'text' ? { text: '文本', width: Math.max(ww, 80), height: Math.max(hh, 24) } : {}
      if (d.tool === 'image' && d.src) patch.src = d.src
      addNode(createNode(d.tool as NodeType, x, y, Math.max(ww, d.tool === 'text' ? 80 : 8), Math.max(hh, d.tool === 'text' ? 24 : 8), patch))
    }
    drag.current = null
    setGuides([])
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch {}
  }

  const commitText = (id: string, text: string) => { updateNodeMeta(id, { text }); setEditing(null) }
  const base = { left: 0, top: 0, width: doc.width, height: doc.height, background: doc.background, position: 'absolute' as const }

  return (
    <div ref={ref} className="canvas-stage" onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      style={{ cursor: space ? 'grab' : tool !== 'select' ? 'crosshair' : undefined }}>
      <div className="canvas-inner" style={{ transform: `translate(${viewport.x}px,${viewport.y}px) scale(${viewport.zoom})`, transformOrigin: '0 0' }}>
        <div style={base} />
        {doc.nodes.map((n) => (
          <NodeView key={n.id} node={n} editingId={editing} onStartEdit={(id) => setEditing(id)} onCommitText={commitText} />
        ))}
        <SelectionLayer nodes={doc.nodes} selection={selection} />
      </div>
      <GuidesLayer guides={guides} viewport={viewport} />
      <ZoomControls />
    </div>
  )
}

type NodeType = 'frame' | 'text' | 'rect' | 'ellipse' | 'image'

function GuidesLayer({ guides, viewport }: { guides: GuideLine[]; viewport: { x: number; y: number; zoom: number } }) {
  if (!guides.length) return null
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      {guides.map((g, i) => {
        if (g.axis === 'x') {
          const left = g.x * viewport.zoom + viewport.x
          const top = g.y1 * viewport.zoom + viewport.y
          const height = Math.max(0, (g.y2 - g.y1) * viewport.zoom)
          return <div key={i} style={{ position: 'absolute', left, top, width: 0, height, borderLeft: '1px dashed #ff2d8a' }} />
        }
        const top = g.y * viewport.zoom + viewport.y
        const left = g.x1 * viewport.zoom + viewport.x
        const width = Math.max(0, (g.x2 - g.x1) * viewport.zoom)
        return <div key={i} style={{ position: 'absolute', left, top, width, height: 0, borderTop: '1px dashed #ff2d8a' }} />
      })}
    </div>
  )
}

function ZoomControls() {
  const { viewport, set, doc } = useEditor()
  const fit = () => {
    if (!doc) return
    const b = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
    const walk = (ns: DesignNode[], ox = 0, oy = 0) => ns.forEach((n) => {
      if (n.visible === false) return
      b.left = Math.min(b.left, ox + n.x); b.top = Math.min(b.top, oy + n.y)
      b.right = Math.max(b.right, ox + n.x + n.width); b.bottom = Math.max(b.bottom, oy + n.y + n.height)
      if (n.children) walk(n.children, ox + n.x, oy + n.y)
    })
    walk(doc.nodes)
    const bw = isFinite(b.left) ? b.right - b.left : doc.width, bh = isFinite(b.top) ? b.bottom - b.top : doc.height
    const el = document.querySelector('.canvas-stage') as HTMLElement | null
    const w = el?.clientWidth || 800, h = el?.clientHeight || 600, pad = 80
    const z = clamp(Math.min((w - pad * 2) / Math.max(1, bw), (h - pad * 2) / Math.max(1, bh), 2), 0.05, 8)
    const ox = isFinite(b.left) ? b.left : 0, oy = isFinite(b.top) ? b.top : 0
    set({ viewport: { x: (w - bw * z) / 2 - ox * z, y: (h - bh * z) / 2 - oy * z, zoom: z } })
  }
  return (
    <div className="zoom-controls">
      <button onClick={() => set({ viewport: { ...viewport, zoom: clamp(viewport.zoom / 1.2, 0.05, 8) } })}>−</button>
      <input className="zoom-val" value={Math.round(viewport.zoom * 100)} onChange={(e) => { const v = Number(e.target.value); if (v >= 5 && v <= 800) set({ viewport: { ...viewport, zoom: v / 100 } }) }} />
      <span className="zoom-pct">%</span>
      <button onClick={() => set({ viewport: { ...viewport, zoom: clamp(viewport.zoom * 1.2, 0.05, 8) } })}>+</button>
      <button onClick={fit}>适配</button>
      <button onClick={() => set({ viewport: { ...viewport, zoom: 1 } })}>100%</button>
    </div>
  )
}
