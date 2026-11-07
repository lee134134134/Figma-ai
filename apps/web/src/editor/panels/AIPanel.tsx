import React, { useEffect, useState } from 'react'
import type { DesignDoc } from '@figma-ai/shared'
import { Sparkles } from 'lucide-react'
import { get, post } from '../../api/client'
import { toast } from '../components/Toast'
import { useEditor } from '../store'
import { commit } from '../commands'

type ProvidersRes = { providers: { id: string; label: string; models: string[]; configured: boolean }[]; active: { provider: string; model: string } }

export function AIPanel({ onPageCreated }: { onPageCreated: (page: { id: string; name: string; doc: DesignDoc }) => void }) {
  const { doc, projectId, aiLoading, set } = useEditor()
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<'create' | 'edit'>('create')
  const [active, setActive] = useState<{ provider: string; model: string } | null>(null)

  const loadProviders = async () => {
    try { const r = await get<ProvidersRes>('/api/ai/providers'); setActive(r.active) } catch {}
  }
  useEffect(() => { loadProviders() }, [])

  const generate = async () => {
    if (!prompt.trim()) return
    set({ aiLoading: true })
    try {
      const r = await post<{ doc: DesignDoc }>('/api/ai/generate', { prompt, mode, doc: mode === 'edit' ? doc : undefined })
      if (mode === 'create') {
        if (!projectId) throw new Error('缺少项目')
        const page = await post<{ id: string; name: string; doc: DesignDoc }>(`/api/projects/${projectId}/pages`, { name: r.doc.name?.slice(0, 20) || 'AI 页面', doc: r.doc })
        onPageCreated(page)
      } else {
        commit((d) => { Object.assign(d, r.doc); d.nodes = r.doc.nodes; d.name = r.doc.name || d.name; d.width = r.doc.width; d.height = r.doc.height; d.background = r.doc.background })
      }
      toast('已生成')
      setPrompt('')
    } catch (e: unknown) {
      const err = e as { status?: number; message?: string }
      const msg = err?.message || '生成失败'
      toast(err?.status === 400 ? `${msg}（右上角设置）` : msg)
    } finally { set({ aiLoading: false }); loadProviders() }
  }

  return (
    <div className="ai-panel">
      <div className="ai-head">
        <span><Sparkles size={14} /> AI 助手</span>
        <button className="model-pill" onClick={() => set({ modelModalOpen: true })}>{active ? `${active.provider}/${active.model}` : '选择模型'}</button>
      </div>
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="例如：设计一个简洁的登录页，包含 logo、表单和主按钮" />
      <div className="ai-modes">
        <label><input type="radio" checked={mode === 'create'} onChange={() => setMode('create')} /> 生成新页面</label>
        <label><input type="radio" checked={mode === 'edit'} onChange={() => setMode('edit')} /> 调整当前页面</label>
      </div>
      <button className="primary" disabled={aiLoading || !prompt.trim()} onClick={generate}>{aiLoading ? '生成中…' : '生成'}</button>
    </div>
  )
}
