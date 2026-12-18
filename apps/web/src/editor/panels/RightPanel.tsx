import React, { useState } from 'react'
import type { DesignNode } from '@runui-ai/shared'
import { findNode, findParentOf, exportHtml, exportReactComponentBundle, exportVueComponentBundle, generateMonorepo } from '@runui-ai/shared'
import type { GeneratedFile } from '@runui-ai/shared'
import { AlignLeft, AlignCenter, AlignRight, AlignStartVertical, AlignCenterVertical, AlignEndVertical, StretchHorizontal, StretchVertical, Download, CheckCircle2, XCircle, Play } from 'lucide-react'
import { useEditor } from '../store'
import { updateNodeMeta, commit } from '../commands'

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

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

function Field({ label, value, onCommit, step = 1, type = 'number' }: { label: string; value: string | number; onCommit: (v: string) => void; step?: number; type?: string }) {
  const [v, setV] = useState(String(value ?? ''))
  const [focus, setFocus] = useState(false)
  const cur = focus ? v : String(value ?? '')
  const commit = () => { setFocus(false); if (cur !== String(value ?? '')) onCommit(cur) }
  return (
    <label className="field">
      <span>{label}</span>
      <input type={type} step={step} value={cur}
        onFocus={(e) => { setFocus(true); setV(String(value ?? '')); e.target.select() }}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </label>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="prop-section"><div className="prop-title">{title}</div>{children}</div>
}

function NameField({ id, name, onSet }: { id: string; name: string; onSet: (n: string) => void }) {
  const [v, setV] = useState(name); const [f, setF] = useState(false)
  const cur = f ? v : name
  return <input className="full-input" value={cur} onFocus={() => { setF(true); setV(name) }} onChange={(e) => setV(e.target.value)}
    onBlur={() => { setF(false); if (cur !== name) onSet(cur) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} key={id} />
}

type VerifyState = { passed: boolean; report?: any; failures?: any[]; iteration?: number; status?: string; task_id?: string; history?: any[]; html?: string } | null

export function RightPanel() {
  const { doc, selection } = useEditor()
  const [tab, setTab] = useState<'props' | 'export' | 'verify'>('props')
  const [selFrontend, setSelFrontend] = useState<'react19' | 'vue3' | null>('react19')
  const [selBackend, setSelBackend] = useState<'nestjs' | 'fastapi' | null>(null)
  const [acceptanceText, setAcceptanceText] = useState('页面包含主标题\n页面包含主要按钮')
  const [verifying, setVerifying] = useState(false)
  const [verifyResult, setVerifyResult] = useState<VerifyState>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [polling, setPolling] = useState(false)
  const [pngScale, setPngScale] = useState<1 | 2>(1)
  const [pngBusy, setPngBusy] = useState(false)
  const [imgBusy, setImgBusy] = useState<'svg' | 'sana' | null>(null)

  const node = doc && selection.length === 1 ? findNode(doc.nodes, selection[0]) : null
  const setNode = (patch: Partial<DesignNode>) => { if (node) updateNodeMeta(node.id, patch) }
  const num = (k: keyof DesignNode) => (val: string) => { const n = Number(val); if (!Number.isNaN(n)) setNode({ [k]: n } as Partial<DesignNode>) }

  const align = (mode: string) => {
    if (!doc || !node) return
    const hit = findParentOf(doc.nodes, node.id)
    const cw = hit?.parent ? hit.parent.width : doc.width
    const ch = hit?.parent ? hit.parent.height : doc.height
    const p: Partial<DesignNode> = {}
    if (mode === 'l') p.x = 0; if (mode === 'hc') p.x = Math.round((cw - node.width) / 2); if (mode === 'r') p.x = Math.round(cw - node.width)
    if (mode === 't') p.y = 0; if (mode === 'vc') p.y = Math.round((ch - node.height) / 2); if (mode === 'b') p.y = Math.round(ch - node.height)
    if (mode === 'fw') { p.x = 0; p.width = cw } if (mode === 'fh') { p.y = 0; p.height = ch }
    setNode(p)
  }

  const onImgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return
    if (f.size > 2 * 1024 * 1024) { alert('图片需 ≤ 2MB'); return }
    const rd = new FileReader(); rd.onload = () => setNode({ src: String(rd.result) }); rd.readAsDataURL(f)
  }

  const buildAcceptance = () => acceptanceText.split('\n').map((s) => s.trim()).filter(Boolean).map((text, i) => ({
    id: `a-${i + 1}`,
    type: 'text_exists' as const,
    description: text,
    expected: text.replace(/^页面包含/, '').trim() || text,
  }))

  const runVerify = async () => {
    if (!doc) return
    setVerifying(true)
    setVerifyResult(null)
    try {
      const html = exportHtml(doc)
      const acceptance = buildAcceptance()
      const res = await fetch('/api/ai/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html, acceptance }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.message || '验证失败')
      setVerifyResult(data)
    } catch (e: any) {
      setVerifyResult({ passed: false, failures: [{ reason: e?.message || '验证服务不可用' }], report: { checked: 0, passed: 0, engine: 'client' } })
    } finally {
      setVerifying(false)
    }
  }

  const generateImage = async (engine: 'svg' | 'sana') => {
    if (!doc || !node || node.type !== 'image') return
    setImgBusy(engine)
    try {
      if (engine === 'sana') {
        // async task to avoid long blocking request
        const startRes = await fetch('/api/ai/images/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doc, nodeId: node.id, prompt: doc.name, engine }),
        })
        const started = await startRes.json()
        if (!startRes.ok) throw new Error(started?.message || '图片任务创建失败')
        const taskId = started?.task_id
        if (!taskId) throw new Error('缺少 task_id')
        for (;;) {
          await new Promise((r) => setTimeout(r, 1500))
          const tr = await fetch(`/api/ai/images/tasks/${taskId}`)
          const t = await tr.json()
          if (!tr.ok) throw new Error(t?.message || '图片任务查询失败')
          if (t.status === 'done' && t.src) { setNode({ src: t.src }); return }
          if (t.status === 'failed') throw new Error(t.error || t.warning || '图片生成失败')
        }
      } else {
        const res = await fetch('/api/ai/images/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doc, nodeId: node.id, prompt: doc.name, engine }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data?.message || '图片生成失败')
        if (data?.src) {
          setNode({ src: data.src })
        } else {
          alert(data?.warning || '未生成图片（可尝试 SVG 引擎，或检查 AI/Sana 配置）')
        }
      }
    } catch (e: any) {
      alert(e?.message || '图片生成失败')
    } finally {
      setImgBusy(null)
    }
  }

  const exportPng = async () => {
    if (!doc) return
    setPngBusy(true)
    try {
      const res = await fetch('/api/ai/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doc, scale: pngScale, format: 'png' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.message || '渲染失败')
      if (data?.engine === 'placeholder') { alert(data?.warning || '渲染服务不可用（占位图）'); return }
      downloadBlob(`${doc.name}@${pngScale}x.png`, base64ToBlob(data.image_base64, 'image/png'))
    } catch (e: any) {
      alert(e?.message || '导出 PNG 失败')
    } finally {
      setPngBusy(false)
    }
  }

  const pollTask = async (id: string) => {
    setPolling(true)
    const tick = async () => {
      const res = await fetch(`/api/ai/design-tasks/${id}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data?.message || '查询任务失败')
      setVerifyResult(data)
      if (data.doc) {
        commit((d) => { Object.assign(d, data.doc); d.nodes = data.doc.nodes; d.name = data.doc.name || d.name; d.width = data.doc.width; d.height = data.doc.height; d.background = data.doc.background })
      }
      if (['passed', 'failed', 'stopped', 'paused'].includes(data.status)) {
        setPolling(false)
        return true
      }
      return false
    }
    try {
      while (true) {
        const done = await tick()
        if (done) break
        await new Promise((r) => setTimeout(r, 800))
      }
    } catch (e: any) {
      setPolling(false)
      setVerifyResult((prev) => ({ ...(prev || { passed: false }), passed: false, failures: [{ reason: e?.message || '轮询失败' }] }))
    }
  }

  const runAutoFix = async () => {
    if (!doc) return
    setVerifying(true)
    setVerifyResult(null)
    try {
      const acceptance = buildAcceptance()
      const res = await fetch('/api/ai/autofix-design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doc, acceptance, maxIterations: 10 }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.message || '启动自动修复失败')
      setTaskId(data.task_id)
      setVerifyResult({ passed: false, status: 'running', task_id: data.task_id, report: { checked: acceptance.length, passed: 0, engine: 'design-rule-mvp' }, failures: [] })
      pollTask(data.task_id)
    } catch (e: any) {
      setVerifyResult({ passed: false, failures: [{ reason: e?.message || '自动修复失败' }], report: { checked: 0, passed: 0, engine: 'client' } })
    } finally {
      setVerifying(false)
    }
  }

  const stopAutoFix = async () => {
    if (!taskId) return
    await fetch(`/api/ai/design-tasks/${taskId}/stop`, { method: 'POST' })
  }

  const pauseAutoFix = async () => {
    if (!taskId) return
    await fetch(`/api/ai/design-tasks/${taskId}/pause`, { method: 'POST' })
  }

  const resumeAutoFix = async () => {
    if (!taskId) return
    await fetch(`/api/ai/design-tasks/${taskId}/resume`, { method: 'POST' })
    pollTask(taskId)
  }

  return (
    <div className="panel right">
      <div className="left-tabs">
        <button className={tab === 'props' ? 'active' : ''} onClick={() => setTab('props')}>配置</button>
        <button className={tab === 'export' ? 'active' : ''} onClick={() => setTab('export')}>导出</button>
        <button className={tab === 'verify' ? 'active' : ''} onClick={() => setTab('verify')}>验证</button>
      </div>

      {tab === 'props' && (
        <>
          <div className="panel-head">属性 / 配置</div>
          {!node && <div className="muted" style={{ padding: 12 }}>未选中图层（可在画布中选择）</div>}
          {node && (
            <>
              <Section title="名称"><NameField id={node.id} name={node.name} onSet={(name) => setNode({ name })} /></Section>
              <Section title="位置与尺寸">
                <div className="grid2">
                  <Field label="X" value={node.x} onCommit={num('x')} />
                  <Field label="Y" value={node.y} onCommit={num('y')} />
                  <Field label="W" value={node.width} onCommit={(v) => { const n = Number(v); if (n >= 1) setNode({ width: n }) }} />
                  <Field label="H" value={node.height} onCommit={(v) => { const n = Number(v); if (n >= 1) setNode({ height: n }) }} />
                </div>
                <div className="grid2">
                  <Field label="旋转" value={node.rotation ?? 0} onCommit={num('rotation')} />
                  <label className="field"><span>透明</span><input type="range" min={0} max={1} step={0.01} value={node.opacity ?? 1} onChange={(e) => setNode({ opacity: Number(e.target.value) })} /></label>
                </div>
              </Section>
              <Section title="外观">
                <div className="row"><span className="lbl">填充</span>
                  {typeof node.fill === 'string' && node.fill.startsWith('#') ? <input type="color" value={node.fill.slice(0, 7)} onChange={(e) => setNode({ fill: e.target.value })} /> : null}
                  <input className="full-input" value={node.fill ?? ''} placeholder="颜色或渐变" onChange={(e) => setNode({ fill: e.target.value })} />
                </div>
                {node.type !== 'ellipse' && <Field label="圆角" value={node.radius ?? 0} onCommit={num('radius')} />}
                <div className="grid2">
                  <Field label="描边宽" value={node.borderWidth ?? 0} onCommit={num('borderWidth')} />
                  <div className="row"><span className="lbl">描边色</span><input type="color" value={node.borderColor?.startsWith('#') ? node.borderColor.slice(0, 7) : '#000000'} onChange={(e) => setNode({ borderColor: e.target.value })} /></div>
                </div>
                <Field label="阴影" value={node.shadow ?? ''} onCommit={(v) => setNode({ shadow: v })} type="text" />
              </Section>
              <Section title="对齐">
                <div className="align-btns">
                  <button title="左对齐" onClick={() => align('l')}><AlignLeft size={14} /></button>
                  <button title="水平居中" onClick={() => align('hc')}><AlignCenter size={14} /></button>
                  <button title="右对齐" onClick={() => align('r')}><AlignRight size={14} /></button>
                  <button title="顶部对齐" onClick={() => align('t')}><AlignStartVertical size={14} /></button>
                  <button title="垂直居中" onClick={() => align('vc')}><AlignCenterVertical size={14} /></button>
                  <button title="底部对齐" onClick={() => align('b')}><AlignEndVertical size={14} /></button>
                  <button title="自适应宽度" onClick={() => align('fw')}><StretchHorizontal size={14} /></button>
                  <button title="自适应高度" onClick={() => align('fh')}><StretchVertical size={14} /></button>
                </div>
              </Section>
              {node.type === 'text' && (
                <Section title="文本">
                  <textarea className="full-input" rows={3} defaultValue={node.text ?? ''} key={node.id + ':t:' + (node.text ?? '')}
                    onBlur={(e) => { if (e.target.value !== (node.text ?? '')) setNode({ text: e.target.value }) }} />
                  <div className="grid2">
                    <Field label="字号" value={node.fontSize ?? 16} onCommit={num('fontSize')} />
                    <label className="field"><span>字重</span>
                      <select value={String(node.fontWeight ?? 400)} onChange={(e) => setNode({ fontWeight: Number(e.target.value) })}>
                        {[300,400,500,600,700,800].map((w) => <option key={w} value={w}>{w}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="row"><span className="lbl">颜色</span><input type="color" value={node.color?.startsWith('#') ? node.color.slice(0, 7) : '#1f2329'} onChange={(e) => setNode({ color: e.target.value })} /><input className="full-input" value={node.color ?? ''} onChange={(e) => setNode({ color: e.target.value })} /></div>
                </Section>
              )}
              {node.type === 'image' && (
                <Section title="图片">
                  <Field label="URL" value={node.src ?? ''} onCommit={(v) => setNode({ src: v })} type="text" />
                  <label className="btn-file">上传图片<input type="file" accept="image/*" hidden onChange={onImgUpload} /></label>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="btn-secondary full" disabled={!!imgBusy} onClick={() => generateImage('svg')}>
                      {imgBusy === 'svg' ? '生成中…' : 'AI 生成图片（SVG）'}
                    </button>
                    <button className="btn-secondary full" disabled={!!imgBusy} onClick={() => generateImage('sana')}>
                      {imgBusy === 'sana' ? '生成中…' : 'AI 生成图片（Sana）'}
                    </button>
                  </div>
                  <div className="muted" style={{ marginTop: 6, fontSize: 11, lineHeight: 1.4 }}>
                    SVG 秒级（需 LLM 可用）；Sana 需本机启用 IMAGE_GEN_ENABLED=1，可能 1~3 分钟。
                  </div>
                </Section>
              )}
            </>
          )}
        </>
      )}

      {tab === 'export' && (
        <div style={{ padding: 12 }}>
          <div className="panel-head" style={{ padding: 0, marginBottom: 12 }}>导出 / 生成代码</div>
          <div className="field-block">
            <label className="lbl">技术栈（可组合：前端+后端；同类只能选一个）</label>
            <div className="stack-group">
              <div className="stack-group-title">前端</div>
              <label className="stack-opt"><input type="checkbox" checked={selFrontend === 'react19'} onChange={() => setSelFrontend(selFrontend === 'react19' ? null : 'react19')} /> React 19（shadcn/ui + Vite + Oxc + TS）</label>
              <label className="stack-opt"><input type="checkbox" checked={selFrontend === 'vue3'} onChange={() => setSelFrontend(selFrontend === 'vue3' ? null : 'vue3')} /> Vue 3（shadcn-vue + Vite + Oxc + TS）</label>
            </div>
            <div className="stack-group">
              <div className="stack-group-title">后端</div>
              <label className="stack-opt"><input type="checkbox" checked={selBackend === 'nestjs'} onChange={() => setSelBackend(selBackend === 'nestjs' ? null : 'nestjs')} /> NestJS + Prisma + PostgreSQL + Redis + Kafka</label>
              <label className="stack-opt"><input type="checkbox" checked={selBackend === 'fastapi'} onChange={() => setSelBackend(selBackend === 'fastapi' ? null : 'fastapi')} /> Python FastAPI + SQLAlchemy</label>
            </div>
          </div>
          <div className="export-actions" style={{ marginTop: 8 }}>
            <button className="primary full" disabled={!doc} onClick={() => doc && download(`${doc.name}.html`, exportHtml(doc), 'text/html')}><Download size={14} /> 下载 HTML</button>
            <div style={{ display: 'flex', gap: 8 }}>
              <select className="full-input" style={{ maxWidth: 90 }} value={pngScale} onChange={(e) => setPngScale(Number(e.target.value) === 2 ? 2 : 1)}>
                <option value={1}>1x</option>
                <option value={2}>2x</option>
              </select>
              <button className="primary full" disabled={!doc || pngBusy} onClick={exportPng}><Download size={14} /> {pngBusy ? '渲染中…' : '导出 PNG'}</button>
            </div>
            <button className="btn-secondary full" disabled={!doc} onClick={() => doc && void downloadZip(`${doc.name}-react-component.zip`, exportReactComponentBundle(doc))}><Download size={14} /> 下载 React 组件包（TS+SCSS+Zod）</button>
            <button className="btn-secondary full" disabled={!doc} onClick={() => doc && void downloadZip(`${doc.name}-vue-component.zip`, exportVueComponentBundle(doc))}><Download size={14} /> 下载 Vue 组件包（TS+SCSS+Zod）</button>
            <button className="btn-secondary full" disabled={!doc || (!selFrontend && !selBackend)} onClick={async () => {
              if (!doc) return
              try {
                const files = generateMonorepo({
                  name: doc.name,
                  doc,
                  frontend: selFrontend,
                  backend: selBackend,
                })
                await downloadZip(`${doc.name}-monorepo.zip`, files)
              } catch (e: any) {
                alert(e?.message || '导出失败')
              }
            }}>
              <Download size={14} /> 生成并导出 Monorepo 代码包{(selFrontend || selBackend) ? `（${[selFrontend, selBackend].filter(Boolean).join(' + ')}）` : ''}
            </button>
          </div>
          <div className="muted" style={{ marginTop: 12, fontSize: 11, lineHeight: 1.5 }}>
            说明：单组件导出为 TS+SCSS Module+Zod+types 的专业组件包（zip）。代码包导出为 Monorepo（apps/web + apps/api + packages/tsconfig，pnpm+turbo）zip；前端统一 Vite+Oxc（rolldown-vite/oxlint）+Tailwind v4+shadcn/ui，后端 NestJS/FastAPI 模板，可按前后端选择组合。
          </div>
        </div>
      )}

      {tab === 'verify' && (
        <div style={{ padding: 12 }}>
          <div className="panel-head" style={{ padding: 0, marginBottom: 12 }}>视觉/验收检测（T2UI）</div>
          <div className="field-block">
            <label className="lbl">验收标准（每行一条，MVP 按文本存在检测）</label>
            <textarea className="full-input" rows={6} value={acceptanceText} onChange={(e) => setAcceptanceText(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="primary full" disabled={!doc || verifying || polling} onClick={runVerify}><Play size={14} /> {verifying ? '检测中…' : '单次检测'}</button>
            <button className="btn-secondary full" disabled={!doc || verifying || polling} onClick={runAutoFix}>自动修复循环</button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn-secondary full" disabled={!taskId} onClick={pauseAutoFix}>暂停</button>
            <button className="btn-secondary full" disabled={!taskId} onClick={resumeAutoFix}>恢复</button>
            <button className="btn-secondary full" disabled={!taskId} onClick={stopAutoFix}>停止</button>
          </div>
          <div className="muted" style={{ marginTop: 8, fontSize: 11, lineHeight: 1.5 }}>
            循环：检测 → 诊断 → 修复 → 再检测（支持暂停/恢复/停止/轮次上限）。严格标准：验收通过 + 结构完整 +（后续）视觉diff&lt;阈值 + 可访问性通过。
          </div>
          {verifyResult && (
            <div className={`verify-result ${verifyResult.passed ? 'pass' : 'fail'}`}>
              <div className="verify-head">
                {verifyResult.passed ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                <span>{verifyResult.passed ? '通过' : (verifyResult.status === 'running' ? '运行中' : verifyResult.status === 'stopped' ? '已停止' : '未通过')}</span>
              </div>
              <div className="muted" style={{ fontSize: 11 }}>
                status: {verifyResult.status || (verifyResult.passed ? 'passed' : 'checked')} · iteration: {verifyResult.iteration ?? 0} · checked: {verifyResult.report?.checked ?? 0}
              </div>
              {!!verifyResult.failures?.length && (
                <ul className="verify-failures">
                  {verifyResult.failures.map((f: any, i: number) => <li key={i}>{f.reason || f.description || JSON.stringify(f)}</li>)}
                </ul>
              )}
              {!!verifyResult.history?.length && (
                <div className="muted" style={{ marginTop: 8, fontSize: 11 }}>
                  历史：{verifyResult.history.map((h: any) => `#${h.iteration}:${h.stage}${h.passed === true ? '(ok)' : ''}`).join(' → ')}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
