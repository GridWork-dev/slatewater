import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/pixelify-sans/400.css'
import '@fontsource/pixelify-sans/600.css'
import { App } from './app/App'

// Opt-in diagnostics are excluded from normal production builds.
if (import.meta.env.DEV || import.meta.env.VITE_QA_HARNESS === '1') {
  if (new URLSearchParams(location.search).has('qa')) void import('./dev/qa-harness')
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
)
