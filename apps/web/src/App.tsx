import React, { useEffect, useState } from 'react'
import { HomeScreen } from './pages/HomeScreen'
import { EditorScreen } from './editor/EditorScreen'
import { ToastHost } from './editor/components/Toast'
import { useEditor } from './editor/store'

function parseHash(): { view: 'home' } | { view: 'editor'; id: string } {
  const h = location.hash.replace(/^#/, '')
  const m = h.match(/^\/p\/(.+)/)
  if (m) return { view: 'editor', id: decodeURIComponent(m[1]) }
  return { view: 'home' }
}

export default function App() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const on = () => setRoute(parseHash())
    window.addEventListener('hashchange', on)
    if (!location.hash) location.hash = '#/'
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const goHome = () => { useEditor.getState().reset(); location.hash = '#/' }
  const open = (id: string) => { location.hash = `#/p/${encodeURIComponent(id)}` }
  return (
    <>
      {route.view === 'home' ? <HomeScreen onOpen={open} /> : <EditorScreen projectId={route.id} onBack={goHome} />}
      <ToastHost />
    </>
  )
}
