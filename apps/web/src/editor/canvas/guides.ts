import type { DesignNode } from '@runui-ai/shared'

export type GuideLine =
  | { axis: 'x'; x: number; y1: number; y2: number }
  | { axis: 'y'; y: number; x1: number; x2: number }

export type Rect = { x: number; y: number; w: number; h: number }

type SnapAxis = { delta: number; dist: number; x?: number; y?: number }

function collectNodes(
  nodes: DesignNode[],
  ox: number,
  oy: number,
  skip: Set<string>,
  skipTree: boolean,
  out: Rect[],
) {
  for (const n of nodes) {
    if (n.visible === false) continue
    const skipped = skipTree || skip.has(n.id)
    const r = { x: ox + n.x, y: oy + n.y, w: n.width, h: n.height }
    if (!skipped) out.push(r)
    if (n.children?.length) collectNodes(n.children, ox + n.x, oy + n.y, skip, skipped, out)
  }
}

export function collectTargets(nodes: DesignNode[], skipIds: string[], docW: number, docH: number): Rect[] {
  const skip = new Set(skipIds)
  const out: Rect[] = []
  collectNodes(nodes, 0, 0, skip, false, out)
  // artboard frame
  out.push({ x: 0, y: 0, w: docW, h: docH })
  return out
}

export function selectionBounds(nodes: DesignNode[], ids: string[]): Rect | null {
  const set = new Set(ids)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const walk = (arr: DesignNode[], ox: number, oy: number) => {
    for (const n of arr) {
      if (n.visible === false) continue
      const x = ox + n.x, y = oy + n.y
      if (set.has(n.id)) {
        minX = Math.min(minX, x); minY = Math.min(minY, y)
        maxX = Math.max(maxX, x + n.width); maxY = Math.max(maxY, y + n.height)
      }
      if (n.children?.length) walk(n.children, ox + n.x, oy + n.y)
    }
  }
  walk(nodes, 0, 0)
  if (!isFinite(minX)) return null
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

export function snapMove(
  moving: Rect,
  targets: Rect[],
  threshold: number,
): { dx: number; dy: number; guides: GuideLine[] } {
  const mx = [moving.x, moving.x + moving.w / 2, moving.x + moving.w]
  const my = [moving.y, moving.y + moving.h / 2, moving.y + moving.h]

  let bestX: SnapAxis | null = null
  let bestY: SnapAxis | null = null

  for (const t of targets) {
    const tx = [t.x, t.x + t.w / 2, t.x + t.w]
    const ty = [t.y, t.y + t.h / 2, t.y + t.h]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const d = tx[j] - mx[i]
        const dist = Math.abs(d)
        if (dist <= threshold && (!bestX || dist < bestX.dist)) bestX = { delta: d, dist, x: tx[j] }
      }
    }
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const d = ty[j] - my[i]
        const dist = Math.abs(d)
        if (dist <= threshold && (!bestY || dist < bestY.dist)) bestY = { delta: d, dist, y: ty[j] }
      }
    }
  }

  const dx = bestX?.delta ?? 0
  const dy = bestY?.delta ?? 0
  const guides: GuideLine[] = []

  if (bestX && bestX.x !== undefined) {
    const x = bestX.x
    let y1 = moving.y + dy
    let y2 = moving.y + moving.h + dy
    for (const t of targets) {
      const tx = [t.x, t.x + t.w / 2, t.x + t.w]
      if (tx.some((v) => Math.abs(v - x) < 0.01)) { y1 = Math.min(y1, t.y); y2 = Math.max(y2, t.y + t.h) }
    }
    guides.push({ axis: 'x', x, y1, y2 })
  }
  if (bestY && bestY.y !== undefined) {
    const y = bestY.y
    let x1 = moving.x + dx
    let x2 = moving.x + moving.w + dx
    for (const t of targets) {
      const ty = [t.y, t.y + t.h / 2, t.y + t.h]
      if (ty.some((v) => Math.abs(v - y) < 0.01)) { x1 = Math.min(x1, t.x); x2 = Math.max(x2, t.x + t.w) }
    }
    guides.push({ axis: 'y', y, x1, x2 })
  }

  return { dx, dy, guides }
}
