import React, { useState } from 'react'
import { Frame, Type, Square, Circle, Image as ImageIcon, Eye, EyeOff, Lock, Unlock, ChevronDown, ChevronRight, Sparkles, Layers, Bot } from 'lucide-react'
import type { DesignDoc, DesignNode } from '@runui-ai/shared'
import { post } from '../../api/client'
import { toast } from '../components/Toast'
import { useEditor } from '../store'
import { commit, duplicateSelected, removeSelected, reorderSelected, updateNodeMeta } from '../commands'

const icons: Record<string, React.ReactNode> = {
  frame: <Frame size={14} />, text: <Type size={14} />, rect: <Square size={14} />, ellipse: <Circle size={14} />, image: <ImageIcon size={14} />,
}

type Menu = { x: number; y: number; id: string } | null

function Row({ node, depth, setMenu }: { node: DesignNode; depth: number; setMenu: (m: Menu) => void }) {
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
      {node.type === 'frame' && open && node.children?.map((c) => <Row key={c.id} node={c} depth={depth + 1} setMenu={setMenu} />)}
    </>
  )
}

export function LeftPanel({ onPageCreated }: { onPageCreated: (page: { id: string; name: string; doc: DesignDoc }) => void }) {
  const { doc, projectId, aiLoading, set } = useEditor()
  const [tab, setTab] = useState<'ai' | 'layers'>('ai')
  const [menu, setMenu] = useState<Menu>(null)
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<'create' | 'edit'>('create')

  const generate = async () => {
    if (!prompt.trim()) return
    set({ aiLoading: true })
    try {
      const r = await post<{ doc: DesignDoc; imageWarnings?: string[] }>('/api/ai/generate', { prompt, mode, doc: mode === 'edit' ? doc : undefined })
      if (mode === 'create') {
        if (!projectId) throw new Error('缺少项目')
        const page = await post<{ id: string; name: string; doc: DesignDoc }>(`/api/projects/${projectId}/pages`, { name: r.doc.name?.slice(0, 20) || 'AI 页面', doc: r.doc })
        onPageCreated(page)
      } else {
        commit((d) => { Object.assign(d, r.doc); d.nodes = r.doc.nodes; d.name = r.doc.name || d.name; d.width = r.doc.width; d.height = r.doc.height; d.background = r.doc.background })
      }
      toast(r.imageWarnings?.length ? `已生成（图片：${r.imageWarnings[0]}）` : '已生成')
      setPrompt('')
    } catch (e: unknown) {
      const err = e as { status?: number; message?: string }
      const msg = err?.message || '生成失败'
      toast(err?.status === 400 ? `${msg}（右上角设置）` : msg)
    } finally { set({ aiLoading: false }) }
  }

  const run = (fn: () => void) => { fn(); setMenu(null) }

  return (
    <div className="panel left left-panel-v2" onClick={() => menu && setMenu(null)}>
      <div className="left-tabs">
        <button className={tab === 'ai' ? 'active' : ''} onClick={() => setTab('ai')}><Bot size={14} /> AI 交互</button>
        <button className={tab === 'layers' ? 'active' : ''} onClick={() => setTab('layers')}><Layers size={14} /> 图层</button>
      </div>

      {tab === 'ai' && (
        <div className="ai-pane">
          <div className="ai-head">
            <span><Sparkles size={14} /> AI 助手 / UI2C</span>
          </div>
          <div className="field-block">
            <label className="lbl">需求描述</label>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} placeholder="例如：设计一个简洁的登录页，包含 logo、表单和主按钮" />
          </div>
          <div className="ai-modes">
            <label><input type="radio" checked={mode === 'create'} onChange={() => setMode('create')} /> 生成新页面</label>
            <label><input type="radio" checked={mode === 'edit'} onChange={() => setMode('edit')} /> 调整当前页面</label>
          </div>
          <button className="primary full" disabled={aiLoading || !prompt.trim()} onClick={generate}>{aiLoading ? '生成中…' : '生成 / 规划'}</button>

          <div className="pipeline-mini">
            <div className="prop-title">UI2C 流水线</div>
            <ol className="pipeline-list">
              {['输入理解', '规划编排', 'DSL 中间表示', '生成渲染', '本地运行验证', '自动修复循环', '一键生成 Docker'].map((s, i) => (
                <li key={s}><span className="step-dot" />{i + 1}. {s}</li>
              ))}
            </ol>
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
              MVP：已接入生成；验证/自动修复由 `ai-service` 提供接口（/verify/render, /verify/autofix）。
            </div>
          </div>
        </div>
      )}

      {tab === 'layers' && (
        <>
          <div className="panel-head">图层</div>
          <div className="layers">
            {doc ? [...doc.nodes].reverse().map((n) => <Row key={n.id} node={n} depth={0} setMenu={setMenu} />) : <div className="muted" style={{ padding: 12 }}>暂无页面</div>}
          </div>
        </>
      )}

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
