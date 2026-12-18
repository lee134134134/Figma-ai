import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Undo2, Redo2, Plus, Download, Settings } from 'lucide-react'
import type { DesignDoc } from '@runui-ai/shared'
import { boundsOfDoc, exportHtml, exportReactComponentBundle, exportVueComponentBundle } from '@runui-ai/shared'
import type { GeneratedFile } from '@runui-ai/shared'
import { get, patch, post, del } from '../api/client'
import { toast } from './components/Toast'
import { useEditor } from './store'
import { copySelected, duplicateSelected, nudgeSelected, pasteClipboard, redo, removeSelected, reorderSelected, setDoc, undo } from './commands'
import { clamp } from './geom'
import { CanvasStage } from './canvas/CanvasStage'
import { LeftPanel } from './panels/LeftPanel'
import { RightPanel } from './panels/RightPanel'
import { Toolbar } from './panels/Toolbar'
import { ModelModal } from './panels/ModelModal'

function download(name: string, content: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click(); URL.revokeObjectURL(a.href)
}

function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
}

async function downloadZip(name: string, files: GeneratedFile[]) {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()
  for (const f of files) zip.file(f.path, f.content)
  const blob = await zip.generateAsync({ type: 'blob' })
  downloadBlob(name, blob)
}

export function EditorScreen({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const s = useEditor()
  const { doc, pages, pageId, dirty, saving, aiLoading, set } = s
  const [err, setErr] = useState<string | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const saveTimer = useRef<number | null>(null)
  const lastSave = useRef<string>('')

  const fitView = useCallback((d: DesignDoc) => {
    const b = boundsOfDoc(d)
    const el = document.querySelector('.canvas-stage') as HTMLElement | null
    const w = el?.clientWidth || 900, h = el?.clientHeight || 600, pad = 80
    const z = clamp(Math.min((w - pad * 2) / Math.max(1, b.width), (h - pad * 2) / Math.max(1, b.height), 2), 0.05, 8)
    set({ viewport: { x: (w - b.width * z) / 2 - b.left * z, y: (h - b.height * z) / 2 - b.top * z, zoom: z } })
  }, [set])

  const doSave = useCallback(async () => {
    const { doc: d, pageId: pid } = useEditor.getState()
    if (!d || !pid) return
    const snap = JSON.stringify(d); if (snap === lastSave.current) { set({ dirty: false, saving: 'saved' }); return }
    set({ saving: 'saving' })
    try { await patch(`/api/pages/${pid}`, { doc: d }); lastSave.current = snap; set({ dirty: false, saving: 'saved' }) }
    catch (e: unknown) { set({ saving: 'error' }); toast((e as { message?: string }).message || '保存失败') }
  }, [set])

  const flushSave = useCallback(async () => { if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null } await doSave() }, [doSave])

  const loadPage = useCallback(async (pid: string, fit = true) => {
    const proj = await get<{ pages: { id: string; name: string; doc: DesignDoc }[] }>(`/api/projects/${projectId}`)
    const p = proj.pages.find((x) => x.id === pid) || proj.pages[0]
    if (!p) return
    setDoc(p.doc); lastSave.current = JSON.stringify(p.doc)
    set({ pageId: p.id, pages: proj.pages.map((x) => ({ id: x.id, name: x.name })), dirty: false, saving: 'saved', selection: [] })
    if (fit) setTimeout(() => fitView(p.doc), 0)
  }, [projectId, set, fitView])

  const switchPage = async (pid: string) => { if (pid === pageId) return; await flushSave(); await loadPage(pid) }

  const load = useCallback(async () => {
    setErr(null)
    try {
      const proj = await get<{ id: string; name: string; pages: { id: string; name: string; doc: DesignDoc }[] }>(`/api/projects/${projectId}`)
      set({ projectId, projectName: proj.name, pages: proj.pages.map((x) => ({ id: x.id, name: x.name })) })
      if (proj.pages[0]) await loadPage(proj.pages[0].id)
    } catch (e: unknown) { setErr((e as { message?: string }).message || '加载失败') }
  }, [projectId, loadPage, set])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!dirty) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(doSave, 800)
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current) }
  }, [dirty, doc, doSave])

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); flushSave(); return }
      if (typing) return
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return }
      if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelected(); return }
      if (mod && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteClipboard(); return }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); return }
      if (e.key === 'Escape') { e.preventDefault(); set({ selection: [], tool: 'select' }); return }
      if (!mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        nudgeSelected(dx, dy)
        return
      }
      if (e.key === ']') { e.preventDefault(); reorderSelected(e.shiftKey ? 'front' : 'forward'); return }
      if (e.key === '[') { e.preventDefault(); reorderSelected(e.shiftKey ? 'bottom' : 'back'); return }
      if (!mod) {
        const map: Record<string, string> = { v: 'select', f: 'frame', t: 'text', r: 'rect', o: 'ellipse', i: 'image' }
        if (map[e.key.toLowerCase()]) set({ tool: map[e.key.toLowerCase()] as never })
      }
    }
    window.addEventListener('keydown', kd); return () => window.removeEventListener('keydown', kd)
  }, [flushSave, set])

  const addPage = async () => {
    await flushSave()
    try {
      const p = await post<{ id: string; name: string; doc: DesignDoc }>(`/api/projects/${projectId}/pages`, { name: '新页面', doc: doc || undefined })
      set({ pages: [...useEditor.getState().pages, { id: p.id, name: p.name }] }); await loadPage(p.id)
    } catch (e: unknown) { toast((e as { message?: string }).message || '新建失败') }
  }
  const renamePage = async (id: string, name: string) => { try { await patch(`/api/pages/${id}`, { name }); set({ pages: pages.map((p) => p.id === id ? { ...p, name } : p) }) } catch {} }
  const deletePage = async (id: string) => {
    if (pages.length <= 1) { toast('至少保留一页'); return }
    try { await del(`/api/pages/${id}`); const next = pages.filter((p) => p.id !== id); set({ pages: next }); if (id === pageId) await loadPage(next[0].id) } catch (e: unknown) { toast((e as { message?: string }).message || '删除失败') }
  }
  const renameProject = async (name: string) => { try { await patch(`/api/projects/${projectId}`, { name }); set({ projectName: name }) } catch {} }
  const onPageCreated = async (page: { id: string; name: string }) => { set({ pages: [...useEditor.getState().pages, { id: page.id, name: page.name }] }); await loadPage(page.id) }

  if (err) return <div className="center-err"><p>{err}</p><button onClick={load}>重试</button><button onClick={onBack}>返回</button></div>

  return (
    <div className="editor-root">
      <div className="topbar">
        <button className="icon-btn" onClick={async () => { await flushSave(); onBack() }} title="返回项目"><ArrowLeft size={16} /></button>
        <input className="proj-name" value={s.projectName} onChange={(e) => set({ projectName: e.target.value })} onBlur={(e) => renameProject(e.target.value)} />
        <div className="tabs">
          {pages.map((p) => (
            <div key={p.id} className={`tab ${p.id === pageId ? 'active' : ''}`} onClick={() => switchPage(p.id)}
              onDoubleClick={() => { const n = window.prompt('页面名', p.name); if (n) renamePage(p.id, n) }} onContextMenu={(e) => { e.preventDefault(); if (window.confirm('删除此页？')) deletePage(p.id) }}>
              {p.name}
            </div>
          ))}
          <button className="icon-btn" onClick={addPage} title="新建页面"><Plus size={14} /></button>
        </div>
        <div className="topbar-right">
          <button className="icon-btn" onClick={undo} title="撤销"><Undo2 size={16} /></button>
          <button className="icon-btn" onClick={redo} title="重做"><Redo2 size={16} /></button>
          <span className={`save-badge ${saving}`}>{saving === 'saving' ? '保存中…' : saving === 'saved' ? '已保存' : saving === 'error' ? '保存失败' : dirty ? '未保存' : ''}</span>
          <div className="rel"><button className="icon-btn" onClick={() => setExportOpen(!exportOpen)} title="导出"><Download size={16} /></button>
            {exportOpen && doc && <div className="ctx-menu" style={{ right: 0, top: 28 }} onMouseLeave={() => setExportOpen(false)}>
              <button onClick={() => { download(`${doc.name}.html`, exportHtml(doc), 'text/html'); setExportOpen(false) }}>下载 HTML</button>
              <button onClick={() => { void downloadZip(`${doc.name}-react-component.zip`, exportReactComponentBundle(doc)); setExportOpen(false) }}>下载 React 组件包</button>
              <button onClick={() => { void downloadZip(`${doc.name}-vue-component.zip`, exportVueComponentBundle(doc)); setExportOpen(false) }}>下载 Vue 组件包</button>
            </div>}
          </div>
          <button className="icon-btn" onClick={() => set({ modelModalOpen: true })} title="模型设置"><Settings size={16} /></button>
        </div>
      </div>
      {aiLoading && <div className="ai-progress"><div /></div>}
      <div className="editor-body">
        <Toolbar />
        <LeftPanel onPageCreated={onPageCreated} />
        <div className="canvas-wrap"><CanvasStage /></div>
        <RightPanel />
      </div>
      <div className="statusbar">画布 {doc?.width}×{doc?.height} · 节点 {doc?.nodes.length ?? 0} · 空格拖拽 · Ctrl+滚轮缩放 · 方向键微调(Shift×10) · Ctrl+S 保存 · UI2C: 理解→规划→DSL→生成→验证→修复→Docker</div>
      <ModelModal />
    </div>
  )
}
