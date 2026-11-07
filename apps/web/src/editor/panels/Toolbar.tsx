import { MousePointer2, Frame, Type, Square, Circle, Image as ImageIcon } from 'lucide-react'
import { useEditor, type Tool } from '../store'

const tools: { id: Tool; icon: React.ReactNode; label: string; key: string }[] = [
  { id: 'select', icon: <MousePointer2 size={16} />, label: '选择', key: 'V' },
  { id: 'frame', icon: <Frame size={16} />, label: '画板', key: 'F' },
  { id: 'text', icon: <Type size={16} />, label: '文字', key: 'T' },
  { id: 'rect', icon: <Square size={16} />, label: '矩形', key: 'R' },
  { id: 'ellipse', icon: <Circle size={16} />, label: '椭圆', key: 'O' },
  { id: 'image', icon: <ImageIcon size={16} />, label: '图片', key: 'I' },
]

export function Toolbar() {
  const { tool, set } = useEditor()
  return (
    <div className="toolbar">
      {tools.map((t) => (
        <button key={t.id} className={tool === t.id ? 'active' : ''} title={`${t.label} (${t.key})`} onClick={() => set({ tool: t.id })}>
          {t.icon}
        </button>
      ))}
    </div>
  )
}
