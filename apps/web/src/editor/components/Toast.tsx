import { create } from 'zustand'

type ToastItem = { id: number; text: string }
let seq = 1
const useToastStore = create<{ items: ToastItem[]; push: (t: string) => void; remove: (id: number) => void }>((set) => ({
  items: [],
  push: (text) => {
    const id = seq++
    set((s) => ({ items: [...s.items, { id, text }] }))
    setTimeout(() => set((s) => ({ items: s.items.filter((i) => i.id !== id) })), 2600)
  },
  remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}))

export const toast = (text: string) => useToastStore.getState().push(text)

export function ToastHost() {
  const items = useToastStore((s) => s.items)
  if (!items.length) return null
  return (
    <div className="toast-host">
      {items.map((t) => (
        <div key={t.id} className="toast-item">{t.text}</div>
      ))}
    </div>
  )
}
