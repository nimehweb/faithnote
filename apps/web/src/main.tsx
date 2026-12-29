import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource-variable/manrope'
import '@fontsource-variable/literata'
import '@fontsource-variable/literata/wght-italic.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/screens.css'
import App from './App'
import { bootApp, useUI } from './lib/store'
import { initAuth } from './lib/auth'

// Prompt mode: a new service worker waits until the user accepts the update, so a deploy
// never swaps files under an open editor. "Offline ready" tells first-time visitors the
// app shell is cached.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    useUI.getState().showToast('A new version of Faith Note is ready', {
      label: 'Reload',
      onClick: () => {
        void updateSW(true)
      },
    })
  },
  onOfflineReady() {
    useUI.getState().showToast('Faith Note is ready to work offline')
  },
})

// Load local data first (including any one-time legacy migration), then restore the session.
// The UI renders immediately from local storage and never waits on the network.
void bootApp()
  .catch((error) => console.error('[faithnote] startup failed', error))
  .finally(() => initAuth())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
