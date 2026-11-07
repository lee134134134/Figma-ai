import React, { memo } from 'react'
import type { DesignNode } from '@figma-ai/shared'
import { computePosition, computeStyle, imageBackground } from '@figma-ai/shared'
import { useEditor } from '../store'

interface Props {
  node: DesignNode
  editingId: string | null
  onStartEdit: (id: string) => void
  onCommitText: (id: string, text: string) => void
}

function NodeViewInner({ node, editingId, onStartEdit, onCommitText }: Props) {
  if (node.visible === false) return null
  const selected = useEditor((s) => s.selection.includes(node.id))
  const pos = computePosition(node) as React.CSSProperties
  const vis = computeStyle(node) as React.CSSProperties
  const base: React.CSSProperties = { ...pos, ...vis, cursor: node.locked ? 'default' : undefined }
  const editing = editingId === node.id && selected

  if (node.type === 'image') {
    const bg = node.fill || imageBackground(node)
    return (
      <div data-node-id={node.id} style={{ ...base, overflow: 'hidden', background: node.src ? vis.background : bg }}>
        {node.src ? <img src={node.src} alt={node.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }} draggable={false} /> : null}
      </div>
    )
  }

  if (node.type === 'text') {
    if (editing) {
      return (
        <div data-node-id={node.id} style={base} contentEditable suppressContentEditableWarning autoFocus
          onBlur={(e) => onCommitText(node.id, e.currentTarget.innerText)}
          onKeyDown={(e) => { if (e.key === 'Escape') (e.target as HTMLElement).blur() }}
        >{node.text ?? ''}</div>
      )
    }
    return (
      <div data-node-id={node.id} style={base} onDoubleClick={(e) => { e.stopPropagation(); if (!node.locked) onStartEdit(node.id) }}>
        {node.text ?? ''}
      </div>
    )
  }

  const children = (node.children || []).map((c) => (
    <NodeView key={c.id} node={c} editingId={editingId} onStartEdit={onStartEdit} onCommitText={onCommitText} />
  ))
  return <div data-node-id={node.id} style={base}>{children}</div>
}

export const NodeView = memo(NodeViewInner)

