import React, { useState } from 'react'
import type { DesignDoc } from '@runui-ai/shared'
import { Sparkles } from 'lucide-react'
import { post } from '../../api/client'
import { toast } from '../components/Toast'
import { useEditor } from '../store'
import { commit } from '../commands'

export function AIPanel({ onPageCreated }: { onPageCreated: (page: { id: string; name: string; doc: DesignDoc }) => void }) {
  const { doc, projectId, aiLoading, set } = useEditor()
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<'create' | 'edit'>('create')
  const [sections, setSections] = useState(false)

  const generate = async () => {
    if (!prompt.trim()) return
    set({ aiLoading: true })
    try {
      const r = await post<{ doc: DesignDoc; imageWarnings?: string[] }>('/api/ai/generate', {
        prompt,
        mode,
        sections: mode === 'create' ? sections : undefined,
        doc: mode === 'edit' ? doc : undefined,
      })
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

  return (
    <div className="ai-panel">
      <div className="ai-head">
        <span><Sparkles size={14} /> AI 助手</span>
      </div>
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="例如：设计一个简洁的登录页，包含 logo、表单和主按钮" />
      <div className="ai-modes">
        <label><input type="radio" checked={mode === 'create'} onChange={() => setMode('create')} /> 生成新页面</label>
        <label><input type="radio" checked={mode === 'edit'} onChange={() => setMode('edit')} /> 调整当前页面</label>
      </div>
      {mode === 'create' && (
        <label className="ai-sections">
          <input type="checkbox" checked={sections} onChange={(e) => setSections(e.target.checked)} /> 分栏目生成（更稳，适合免费模型）
        </label>
      )}
      <button className="primary" disabled={aiLoading || !prompt.trim()} onClick={generate}>{aiLoading ? '生成中…' : '生成'}</button>
    </div>
  )
}
