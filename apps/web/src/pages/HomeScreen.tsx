import React, { useEffect, useState } from 'react'
import { Plus, Trash2, FolderOpen } from 'lucide-react'
import { del, get, post } from '../api/client'
import { toast } from '../editor/components/Toast'

type Project = { id: string; name: string; createdAt?: string; updatedAt?: string; pageCount?: number }

function fmt(d?: string) { return d ? new Date(d).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '' }

export function HomeScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const [list, setList] = useState<Project[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = async () => {
    setErr(null)
    try { setList(await get<Project[]>('/api/projects')) } catch (e: unknown) { setErr((e as { message?: string }).message || '无法连接后端'); setList([]) }
  }
  useEffect(() => { load() }, [])

  const create = async () => {
    const name = window.prompt('项目名称', '未命名项目')
    if (!name) return
    try { const p = await post<Project>('/api/projects', { name }); setList((l) => [p, ...(l || [])]); onOpen(p.id) }
    catch (e: unknown) { toast((e as { message?: string }).message || '创建失败') }
  }
  const remove = async (id: string) => {
    if (!window.confirm('删除该项目？')) return
    try { await del(`/api/projects/${id}`); setList((l) => (l || []).filter((x) => x.id !== id)) }
    catch (e: unknown) { toast((e as { message?: string }).message || '删除失败') }
  }

  return (
    <div className="home">
      <div className="home-wrap">
        <div className="home-brand">
          <div className="home-logo">✦ Figma AI</div>
          <div className="home-sub">一句话生成设计稿 · 拖拽编辑 · 一键导出 HTML / React</div>
          <div className="home-actions"><button className="home-create" onClick={create}><Plus size={14} /> 新建项目</button></div>
        </div>
        {err && <div className="center-err"><p>{err}</p><button onClick={load}>重试</button></div>}
        {list && !err && (
          <div className="proj-grid">
            {list.length === 0 && <div className="muted">还没有项目，点击上方新建</div>}
            {list.map((p) => (
              <div key={p.id} className="proj-card" onClick={() => onOpen(p.id)}>
                <div className="proj-card-name"><FolderOpen size={16} /> {p.name}</div>
                <div className="proj-meta">{p.pageCount ?? 0} 页 · {fmt(p.updatedAt || p.createdAt)}</div>
                <button className="icon-btn proj-del" title="删除" onClick={(e) => { e.stopPropagation(); remove(p.id) }}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
        {!list && !err && <div className="muted" style={{ padding: 24 }}>加载中…</div>}
      </div>
    </div>
  )
}
