import React, { useState } from 'react'
import type { DesignNode } from '@figma-ai/shared'
import { findNode, findParentOf } from '@figma-ai/shared'
import { AlignLeft, AlignCenter, AlignRight, AlignStartVertical, AlignCenterVertical, AlignEndVertical, StretchHorizontal, StretchVertical } from 'lucide-react'
import { useEditor } from '../store'
import { updateNodeMeta } from '../commands'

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

export function RightPanel() {
  const { doc, selection } = useEditor()
  if (!doc) return <div className="panel right" />
  const node = selection.length === 1 ? findNode(doc.nodes, selection[0]) : null
  if (!node) return <div className="panel right"><div className="panel-head">属性</div><div className="muted" style={{ padding: 12 }}>未选中图层</div></div>
  const set = (patch: Partial<DesignNode>) => updateNodeMeta(node.id, patch)
  const num = (k: keyof DesignNode) => (val: string) => { const n = Number(val); if (!Number.isNaN(n)) set({ [k]: n } as Partial<DesignNode>) }
  const align = (mode: string) => {
    const hit = findParentOf(doc.nodes, node.id)
    const cw = hit?.parent ? hit.parent.width : doc.width
    const ch = hit?.parent ? hit.parent.height : doc.height
    const p: Partial<DesignNode> = {}
    if (mode === 'l') p.x = 0; if (mode === 'hc') p.x = Math.round((cw - node.width) / 2); if (mode === 'r') p.x = Math.round(cw - node.width)
    if (mode === 't') p.y = 0; if (mode === 'vc') p.y = Math.round((ch - node.height) / 2); if (mode === 'b') p.y = Math.round(ch - node.height)
    if (mode === 'fw') { p.x = 0; p.width = cw } if (mode === 'fh') { p.y = 0; p.height = ch }
    set(p)
  }
  const onImgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return
    if (f.size > 2 * 1024 * 1024) { alert('图片需 ≤ 2MB'); return }
    const rd = new FileReader(); rd.onload = () => set({ src: String(rd.result) }); rd.readAsDataURL(f)
  }
  return (
    <div className="panel right">
      <div className="panel-head">属性</div>
      <Section title="名称"><NameField id={node.id} name={node.name} onSet={(name) => set({ name })} /></Section>
      <Section title="位置与尺寸">
        <div className="grid2">
          <Field label="X" value={node.x} onCommit={num('x')} />
          <Field label="Y" value={node.y} onCommit={num('y')} />
          <Field label="W" value={node.width} onCommit={(v) => { const n = Number(v); if (n >= 1) set({ width: n }) }} />
          <Field label="H" value={node.height} onCommit={(v) => { const n = Number(v); if (n >= 1) set({ height: n }) }} />
        </div>
        <div className="grid2">
          <Field label="旋转" value={node.rotation ?? 0} onCommit={num('rotation')} />
          <label className="field"><span>透明</span><input type="range" min={0} max={1} step={0.01} value={node.opacity ?? 1} onChange={(e) => set({ opacity: Number(e.target.value) })} /></label>
        </div>
        <div className="muted" style={{ textAlign: 'right', fontSize: 10 }}>{Math.round((node.opacity ?? 1) * 100)}%</div>
      </Section>
      <Section title="外观">
        <div className="row"><span className="lbl">填充</span>
          {typeof node.fill === 'string' && node.fill.startsWith('#') ? <input type="color" value={node.fill.slice(0, 7)} onChange={(e) => set({ fill: e.target.value })} /> : null}
          <input className="full-input" value={node.fill ?? ''} placeholder="颜色或渐变" onChange={(e) => set({ fill: e.target.value })} />
        </div>
        {node.type !== 'ellipse' && <Field label="圆角" value={node.radius ?? 0} onCommit={num('radius')} />}
        <div className="grid2">
          <Field label="描边宽" value={node.borderWidth ?? 0} onCommit={num('borderWidth')} />
          <div className="row"><span className="lbl">描边色</span><input type="color" value={node.borderColor?.startsWith('#') ? node.borderColor.slice(0, 7) : '#000000'} onChange={(e) => set({ borderColor: e.target.value })} /></div>
        </div>
        <Field label="阴影" value={node.shadow ?? ''} onCommit={(v) => set({ shadow: v })} type="text" />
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
            onBlur={(e) => { if (e.target.value !== (node.text ?? '')) set({ text: e.target.value }) }} />
          <div className="grid2">
            <Field label="字号" value={node.fontSize ?? 16} onCommit={num('fontSize')} />
            <label className="field"><span>字重</span>
              <select value={String(node.fontWeight ?? 400)} onChange={(e) => set({ fontWeight: Number(e.target.value) })}>
                {[300,400,500,600,700,800].map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </label>
          </div>
          <div className="row"><span className="lbl">对齐</span>
            {(['left','center','right'] as const).map((a) => <button key={a} className={node.align === a ? 'mini active' : 'mini'} onClick={() => set({ align: a })}>{a}</button>)}
          </div>
          <div className="grid2">
            <Field label="行高" value={node.lineHeight ?? 1.5} onCommit={num('lineHeight')} step={0.1} />
            <Field label="字距" value={node.letterSpacing ?? 0} onCommit={num('letterSpacing')} step={0.5} />
          </div>
          <div className="row"><span className="lbl">颜色</span><input type="color" value={node.color?.startsWith('#') ? node.color.slice(0, 7) : '#1f2329'} onChange={(e) => set({ color: e.target.value })} /><input className="full-input" value={node.color ?? ''} onChange={(e) => set({ color: e.target.value })} /></div>
        </Section>
      )}
      {node.type === 'image' && (
        <Section title="图片">
          <Field label="URL" value={node.src ?? ''} onCommit={(v) => set({ src: v })} type="text" />
          <label className="btn-file">上传图片<input type="file" accept="image/*" hidden onChange={onImgUpload} /></label>
        </Section>
      )}
    </div>
  )
}
