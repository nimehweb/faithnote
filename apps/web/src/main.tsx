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
import { bootApp } from './lib/store'
import { initAuth } from './lib/auth'

registerSW({ immediate: true })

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
