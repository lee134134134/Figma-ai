import type { DesignNode } from '@figma-ai/shared'

export function worldBounds(nodes: DesignNode[], id: string, ox = 0, oy = 0): { x: number; y: number; w: number; h: number } | null {
  for (const n of nodes) {
    if (n.id === id) return { x: ox + n.x, y: oy + n.y, w: n.width, h: n.height }
    if (n.children?.length) {
      const hit = worldBounds(n.children, id, ox + n.x, oy + n.y)
      if (hit) return hit
    }
  }
  return null
}

export function clamp(v: number, min: number, max: number) { return Math.max(min, Math.min(max, v)) }

export function screenToWorld(sx: number, sy: number, rect: DOMRect, vp: { x: number; y: number; zoom: number }) {
  return { x: (sx - rect.left - vp.x) / vp.zoom, y: (sy - rect.top - vp.y) / vp.zoom }
}
