import React from 'react'
import type { DesignNode } from '@figma-ai/shared'
import { worldBounds } from '../geom'

const HANDLES = ['nw','n','ne','e','se','s','sw','w'] as const

function Box({ x, y, w, h, showHandles }: { x: number; y: number; w: number; h: number; showHandles: boolean }) {
  const pts: Record<string, { cx: number; cy: number; cur: string }> = {
    nw: { cx: x, cy: y, cur: 'nwse-resize' }, n: { cx: x + w / 2, cy: y, cur: 'ns-resize' },
    ne: { cx: x + w, cy: y, cur: 'nesw-resize' }, e: { cx: x + w, cy: y + h / 2, cur: 'ew-resize' },
    se: { cx: x + w, cy: y + h, cur: 'nwse-resize' }, s: { cx: x + w / 2, cy: y + h, cur: 'ns-resize' },
    sw: { cx: x, cy: y + h, cur: 'nesw-resize' }, w: { cx: x, cy: y + h / 2, cur: 'ew-resize' },
  }
  return (
    <>
      <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, border: '1.5px solid #0d99ff', pointerEvents: 'none', boxSizing: 'border-box' }} />
      {showHandles && HANDLES.map((k) => (
        <div key={k} data-handle={k} style={{
          position: 'absolute', left: pts[k].cx - 4, top: pts[k].cy - 4, width: 8, height: 8,
          background: '#fff', border: '1px solid #0d99ff', boxSizing: 'border-box', cursor: pts[k].cur, pointerEvents: 'auto',
        }} />
      ))}
    </>
  )
}

export function SelectionLayer({ nodes, selection }: { nodes: DesignNode[]; selection: string[] }) {
  if (!selection.length) return null
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
      {selection.map((id) => {
        const b = worldBounds(nodes, id)
        if (!b) return null
        return <Box key={id} x={b.x} y={b.y} w={b.w} h={b.h} showHandles={selection.length === 1} />
      })}
    </div>
  )
}
