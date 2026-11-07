import React, { useState } from 'react'
import { Frame, Type, Square, Circle, Image as ImageIcon, Eye, EyeOff, Lock, Unlock, ChevronDown, ChevronRight } from 'lucide-react'
import type { DesignNode } from '@figma-ai/shared'
import { useEditor } from '../store'
import { duplicateSelected, removeSelected, reorderSelected, updateNodeMeta } from '../commands'

const icons: Record<string, React.ReactNode> = {
  frame: <Frame size={14} />, text: <Type size={14} />, rect: <Square size={14} />, ellipse: <Circle size={14} />, image: <ImageIcon size={14} />,
}

type Menu = { x: number; y: number; id: string } | null

function Row({ node, depth, menu, setMenu }: { node: DesignNode; depth: number; menu: Menu; setMenu: (m: Menu) => void }) {
  const { selection, set } = useEditor()
  const [open, setOpen] = useState(true)
  const [renaming, setRenaming] = useState(false)
  const sel = selection.includes(node.id)
  return (
    <>
      <div className={`layer-row ${sel ? 'sel' : ''}`} style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => set({ selection: [node.id] })}
        onDoubleClick={(e) => { e.stopPropagation(); setRenaming(true) }}
        onContextMenu={(e) => { e.preventDefault(); set({ selection: [node.id] }); setMenu({ x: e.clientX, y: e.clientY, id: node.id }) }}>
        {node.type === 'frame' ? (
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</button>
        ) : <span style={{ width: 18 }} />}
        <span className="layer-icon">{icons[node.type]}</span>
        {renaming ? (
          <input className="layer-name-input" defaultValue={node.name} autoFocus
            onBlur={(e) => { updateNodeMeta(node.id, { name: e.target.value || node.name }); setRenaming(false) }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(false) }} />
        ) : <span className="layer-name">{node.name}</span>}
        <button className="icon-btn" title={node.visible === false ? '显示' : '隐藏'} onClick={(e) => { e.stopPropagation(); updateNodeMeta(node.id, { visible: node.visible === false }) }}>
          {node.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
        </button>
        <button className="icon-btn" title={node.locked ? '解锁' : '锁定'} onClick={(e) => { e.stopPropagation(); updateNodeMeta(node.id, { locked: !node.locked }) }}>
          {node.locked ? <Lock size={13} /> : <Unlock size={13} />}
        </button>
      </div>
      {node.type === 'frame' && open && node.children?.map((c) => <Row key={c.id} node={c} depth={depth + 1} menu={menu} setMenu={setMenu} />)}
    </>
  )
}

export function LeftPanel() {
  const { doc } = useEditor()
  const [menu, setMenu] = useState<Menu>(null)
  if (!doc) return <div className="panel left" />
  const run = (fn: () => void) => { fn(); setMenu(null) }
  return (
    <div className="panel left" onClick={() => menu && setMenu(null)}>
      <div className="panel-head">图层</div>
      <div className="layers">
        {[...doc.nodes].reverse().map((n) => <Row key={n.id} node={n} depth={0} menu={menu} setMenu={setMenu} />)}
      </div>
      {menu && (
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onMouseLeave={() => setMenu(null)}>
          <button onClick={() => run(() => reorderSelected('front'))}>置顶</button>
          <button onClick={() => run(() => reorderSelected('forward'))}>前移</button>
          <button onClick={() => run(() => reorderSelected('back'))}>后移</button>
          <button onClick={() => run(() => reorderSelected('bottom'))}>置底</button>
          <div className="ctx-sep" />
          <button onClick={() => run(duplicateSelected)}>复制一份</button>
          <button onClick={() => run(removeSelected)}>删除</button>
        </div>
      )}
    </div>
  )
}
