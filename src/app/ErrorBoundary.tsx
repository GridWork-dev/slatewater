import { Component, type ErrorInfo, type ReactNode } from 'react'

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Workspace failed to render', error, info.componentStack)
  }

  render() {
    if (this.state.failed) {
      return (
        <main role="alert" style={{ padding: '2rem', fontFamily: 'Pixelify Sans, monospace' }}>
          <h1>The workspace could not open</h1>
          <p>Reload to try again. Previously saved workspaces remain in this browser.</p>
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
        </main>
      )
    }
    return this.props.children
  }
}
