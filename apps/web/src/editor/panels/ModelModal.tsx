import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { get, put } from '../../api/client'
import { toast } from '../components/Toast'
import { useEditor } from '../store'

type Prov = { id: string; label: string; type?: string; defaultModel?: string; models: string[]; hasKey?: boolean; configured: boolean }
type ProvEdit = { apiKey?: string; baseUrl?: string; modelsUrl?: string }
type Res = { providers: Prov[]; active: { provider: string; model: string } }

export function ModelModal() {
  const { modelModalOpen, set } = useEditor()
  const [data, setData] = useState<Res | null>(null)
  const [provider, setProvider] = useState('')
  const [model, setModel] = useState('')
  const [edits, setEdits] = useState<Record<string, ProvEdit>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!modelModalOpen) return
    get<Res>('/api/ai/providers').then((r) => {
      setData(r); setProvider(r.active?.provider || ''); setModel(r.active?.model || ''); setEdits({})
    }).catch((e) => toast(e.message || '加载失败'))
  }, [modelModalOpen])

  if (!modelModalOpen) return null
  const close = () => set({ modelModalOpen: false })

  const save = async () => {
    setSaving(true)
    try {
      const body: Record<string, unknown> = { provider, model }
      const pe: Record<string, ProvEdit> = {}
      for (const [k, v] of Object.entries(edits)) if (v.apiKey || v.baseUrl || v.modelsUrl) pe[k] = v
      if (Object.keys(pe).length) body.providers = pe
      await put('/api/ai/settings', body)
      toast('已保存')
      close()
    } catch (e: unknown) { toast((e as { message?: string }).message || '保存失败') }
    finally { setSaving(false) }
  }

  const setEdit = (id: string, patch: ProvEdit) => setEdits((s) => ({ ...s, [id]: { ...(s[id] || {}), ...patch } }))

  return (
    <div className="modal-mask" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><span>模型设置</span><button className="icon-btn" onClick={close}><X size={16} /></button></div>
        <div className="modal-body">
          <div className="muted" style={{ marginBottom: 4 }}>当前仅支持 OpenCode Go 账户的免费模型。</div>
          {!data ? <div className="muted">加载中…</div> : data.providers.map((p) => (
            <div key={p.id} className={`prov-card ${provider === p.id ? 'active' : ''}`}>
              <div className="prov-top" onClick={() => { setProvider(p.id); if (!p.models.includes(model)) setModel(p.models[0] || p.defaultModel || '') }}>
                <div><strong>{p.label}</strong> {p.configured && <span className="badge">已配置</span>}</div>
                <button className="mini" onClick={(e) => { e.stopPropagation(); setExpanded(expanded === p.id ? null : p.id) }}>配置</button>
              </div>
              <div className="prov-models">
                {p.models.map((m) => (
                  <label key={m}><input type="radio" name="model" checked={provider === p.id && model === m} onChange={() => { setProvider(p.id); setModel(m) }} /> {m}</label>
                ))}
              </div>
              {expanded === p.id && (
                <div className="prov-edit">
                  <input placeholder="API Key（留空不变）" type="password" value={edits[p.id]?.apiKey ?? ''} onChange={(e) => setEdit(p.id, { apiKey: e.target.value })} />
                  <input placeholder="Base URL（可选）" value={edits[p.id]?.baseUrl ?? ''} onChange={(e) => setEdit(p.id, { baseUrl: e.target.value })} />
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="modal-foot"><button className="primary" disabled={saving} onClick={save}>{saving ? '保存中…' : '保存'}</button></div>
      </div>
    </div>
  )
}
