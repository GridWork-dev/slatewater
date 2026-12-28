import { AppShell } from '../ui/AppShell'
import { ErrorBoundary } from './ErrorBoundary'
import { RecoveryDriver } from './RecoveryDriver'

export function App() {
  return <ErrorBoundary><RecoveryDriver /><AppShell /></ErrorBoundary>
}
