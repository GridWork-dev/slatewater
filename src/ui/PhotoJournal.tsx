import { useEffect, useState } from 'react'
import { captureTankPhoto, loadPhotos, savePhotos, type PhotoPair, type TankPhoto } from '../observation/photos'
import { useWorkspaceStore } from '../state/workspace-store'

const minutes = (seconds: number) => `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`
export function PhotoJournal({ close }: { close(): void }) {
  const workspace = useWorkspaceStore(s => s.workspace)
  const [pair, setPair] = useState<PhotoPair | null>(null)
  const [busy, setBusy] = useState(true)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let live = true; setPair(null); setBusy(true)
    void loadPhotos(workspace.id).then(value => { if (live) setPair(value) }).catch(() => { if (live) setNotice('Saved photos could not be read.') }).finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [workspace.id])
  const take = async (baseline: boolean) => {
    setBusy(true)
    try {
      const photo = captureTankPhoto(baseline ? undefined : pair?.before.frame)
      const next = baseline || !pair ? { before: photo } : { ...pair, after: photo }
      await savePhotos(workspace.id, next); setPair(next); setNotice('Photo saved on this browser.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Photo could not be saved.') }
    finally { setBusy(false) }
  }
  const showPhoto = (photo: TankPhoto, label: string) => <figure>
    <img src={photo.image} alt={`${label} aquarium at ${minutes(photo.elapsedSeconds)} active time`} />
    <figcaption>{label} · {minutes(photo.elapsedSeconds)} <a download={`tank-${label.toLowerCase()}.png`} href={photo.image}>Download PNG</a></figcaption>
  </figure>
  return <aside className="station-drawer photo-journal" aria-label="Tank photos">
    <div className="drawer-header"><div><p className="eyebrow">WATCH IT GROW</p><h2>Tank photos</h2></div><button onClick={close} aria-label="Close tank photos">×</button></div>
    <p>Keep a before/after pair. The second photo uses the same viewpoint, even if you have moved the camera.</p>
    <div className="photo-actions">
      <button disabled={busy} onClick={() => void take(true)}>{pair ? 'Replace baseline' : 'Take baseline'}</button>
      <button disabled={busy || !pair} onClick={() => void take(false)}>Capture after</button>
    </div>
    {pair ? <div className="photo-pair">{showPhoto(pair.before, 'Before')}{pair.after ? showPhoto(pair.after, 'After') : <p>Return after growing or rearranging your tank to capture the change.</p>}</div> : <p className="empty-state">Your photos will appear here. Named tank saves stay separate.</p>}
    <p className="photo-milestone">Optional · observe for 10 active minutes: {Math.min(10, Math.floor(workspace.elapsedSeconds / 60))}/10 min</p>
    <p className="subtle">Tank time pauses while this panel is open.</p>
    <div className="drawer-action"><button onClick={() => { close(); useWorkspaceStore.getState().setManualPaused(false) }}>Observe growth</button></div>
    {notice && <p role="status">{notice}</p>}
  </aside>
}
