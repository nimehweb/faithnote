import { OfflineBanner } from './components/OfflineBanner'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Link, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { Shell } from './components/Shell'
import { Toast } from './components/Toast'
import { useApp } from './lib/store'
import { useSyncLifecycle } from './lib/sync/useSyncLifecycle'
import { Home } from './screens/Home'
import { Notes } from './screens/Notes'
import { Prayer } from './screens/Prayer'
import { More } from './screens/More'

const NoteEditor = lazy(() =>
  import('./screens/NoteEditor').then((m) => ({ default: m.NoteEditor })),
)
const SmartNotes = lazy(() =>
  import('./screens/SmartNotes').then((m) => ({ default: m.SmartNotes })),
)
const Bible = lazy(() => import('./screens/Bible').then((m) => ({ default: m.Bible })))
const SavedVerses = lazy(() =>
  import('./screens/SavedVerses').then((m) => ({ default: m.SavedVerses })),
)
const FaithAI = lazy(() => import('./screens/FaithAI').then((m) => ({ default: m.FaithAI })))
const Plans = lazy(() => import('./screens/Plans').then((m) => ({ default: m.Plans })))
const PlanDetail = lazy(() => import('./screens/Plans').then((m) => ({ default: m.PlanDetail })))
const Growth = lazy(() => import('./screens/Growth').then((m) => ({ default: m.Growth })))
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })))
const Welcome = lazy(() => import('./screens/Welcome').then((m) => ({ default: m.Welcome })))
const Privacy = lazy(() => import('./screens/Privacy').then((m) => ({ default: m.Privacy })))
const Tasks = lazy(() => import('./screens/Tasks').then((m) => ({ default: m.Tasks })))

function SyncLifecycle() {
  useSyncLifecycle()
  return null
}

function ThemeSync() {
  const theme = useApp((s) => s.theme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#08132A' : '#F5F2EA')
  }, [theme])
  return null
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function NotFound() {
  return (
    <div className="screen">
      <div className="not-found">
        <h1>This page is not here</h1>
        <p>The link may be old, or the note was deleted.</p>
        <Link to="/" className="btn btn--primary">
          Go home
        </Link>
      </div>
    </div>
  )
}

function Loading() {
  return (
    <div className="screen" aria-busy="true">
      <p className="muted small" style={{ padding: '32px 0' }}>
        Loading…
      </p>
    </div>
  )
}

function Workspace({ dock = false }: { dock?: boolean }) {
  return (
    <main className={dock ? 'app-main app-main--workspace app-main--dock' : 'app-main app-main--workspace'}>
      <OfflineBanner />
      <Outlet />
    </main>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeSync />
      <ScrollToTop />
      <SyncLifecycle />
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/" element={<Home />} />
            <Route path="/notes" element={<Notes />} />
            <Route path="/bible" element={<Bible />} />
            <Route path="/verses" element={<SavedVerses />} />
            <Route path="/prayer" element={<Prayer />} />
            <Route path="/more" element={<More />} />
            <Route path="/plans" element={<Plans />} />
            <Route path="/plans/:planId" element={<PlanDetail />} />
            <Route path="/growth" element={<Growth />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route element={<Workspace />}>
            <Route path="/notes/:noteId" element={<NoteEditor />} />
          </Route>
          <Route element={<Workspace dock />}>
            <Route path="/smart-notes" element={<SmartNotes />} />
            <Route path="/faith-ai" element={<FaithAI />} />
          </Route>
          <Route path="/welcome" element={<Welcome />} />
        </Routes>
      </Suspense>
      <Toast />
    </BrowserRouter>
  )
}
