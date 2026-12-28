import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { MOUSE, MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { useRenderSettings } from '../state/render-settings'
import { useWorkspaceStore } from '../state/workspace-store'
import { fitBuildFrame, fitObserveFrame, type CameraFrame } from './camera-framing'
import { canNavigateTank } from '../state/input-permissions'
import { resolveAttachmentPose } from '../editor/attachments'

const copy = (f: CameraFrame): CameraFrame => ({ position:f.position.clone(), target:f.target.clone(), zoom:f.zoom })

/** Camera poses are session preferences; they never enter a saved tank document. */
export function CameraRig() {
  const controls = useRef<OrbitControlsImpl>(null)
  const buildCamera = useMemo(() => { const c=new OrthographicCamera(-.6,.6,.48,-.48,.01,15);c.position.set(.76,.72,.92);return c }, [])
  const observeCamera = useMemo(() => { const c=new PerspectiveCamera(35,1,.01,15);c.position.set(.64,.51,.9);return c }, [])
  const { set, size, invalidate } = useThree()
  const allowed=useWorkspaceStore(canNavigateTank)
  const edit=useWorkspaceStore(s=>s.screen==='play'&&s.interactionMode==='edit')
  const shelf=useWorkspaceStore(s=>s.station==='catalog')
  const uiScale=useWorkspaceStore(s=>s.uiScale)
  const workspaceKey=useWorkspaceStore(s=>`${s.workspace.id}/${s.workspace.tank.widthM}/${s.workspace.tank.heightM}/${s.workspace.tank.depthM}`)
  const observeView=useWorkspaceStore(s=>s.cameraView)
  const gestureActive=useWorkspaceStore(s=>s.gestureActive)
  const tool=useWorkspaceStore(s=>s.editorTool)
  const placement=useWorkspaceStore(s=>s.placementAssetId)
  const buildView=useRenderSettings(s=>s.buildView)
  const revision=useRenderSettings(s=>s.cameraRevision)
  const focusRevision=useRenderSettings(s=>s.cameraFocusRevision)
  const fitRevision=useRenderSettings(s=>s.cameraFitRevision)
  const camera=edit?buildCamera:observeCamera
  const key=`${workspaceKey}/${edit?'build':'observe'}/${edit?buildView:observeView}/${edit&&shelf?'shelf':'clear'}/${uiScale}`
  const frames=useRef(new Map<string,CameraFrame>())
  const applied=useRef({ key:'',revision:-1,mode:'',workspaceKey:'' })
  const desired=useRef<CameraFrame|null>(null)
  const transitioning=useRef(false)
  const appliedFocus=useRef(focusRevision), appliedFit=useRef(fitRevision)

  const save=()=>frames.current.set(key,{position:camera.position.clone(),target:controls.current?.target.clone()??desired.current?.target.clone()??new Vector3(0,.17,0),zoom:camera.zoom})
  const preset=():CameraFrame=>{
    const state=useWorkspaceStore.getState()
    if(edit)return fitBuildFrame(buildView,state.workspace.tank,size.width,size.height,state.uiScale,state.station==='catalog')
    return fitObserveFrame(observeView==='front',state.workspace.tank,size.width,size.height)
  }
  const apply=(f:CameraFrame,immediate=false)=>{
    desired.current=copy(f);transitioning.current=!immediate
    if(immediate){camera.position.copy(f.position);camera.zoom=f.zoom;camera.lookAt(f.target);camera.updateProjectionMatrix();controls.current?.target.copy(f.target);controls.current?.update();frames.current.set(key,copy(f))}
    invalidate()
  }

  useLayoutEffect(()=>{
    if(camera instanceof PerspectiveCamera)camera.aspect=size.width/Math.max(1,size.height)
    else {camera.left=-.48*size.width/Math.max(1,size.height);camera.right=-camera.left;camera.top=.48;camera.bottom=-.48}
    camera.updateProjectionMatrix();set({camera});invalidate()
    const mode=edit?'build':'observe', previous=applied.current
    if(previous.key!==key||previous.revision!==revision){
      const reset=previous.revision!==-1&&previous.revision!==revision
      apply(!reset&&frames.current.has(key)?frames.current.get(key)!:preset(),previous.mode!==mode||previous.workspaceKey!==workspaceKey)
      applied.current={key,revision,mode,workspaceKey}
    }
  },[camera,edit,key,revision,size.width,size.height,set,workspaceKey])

  useEffect(()=>{
    if(focusRevision===appliedFocus.current)return
    appliedFocus.current=focusRevision
    const state=useWorkspaceStore.getState(), id=useRenderSettings.getState().cameraFocusId
    const object=state.workspace.tank.objects.find(o=>o.id===id)
    if(!edit||!object)return
    const pose=resolveAttachmentPose(state.workspace.tank,object)
    const target=new Vector3(...pose.position).add(new Vector3(0,.04,0))
    const previousTarget=controls.current?.target??new Vector3(0,.17,0)
    apply({position:camera.position.clone().add(target.clone().sub(previousTarget)),target,zoom:camera.zoom})
  },[focusRevision,edit])
  useEffect(()=>{
    if(fitRevision===appliedFit.current)return
    appliedFit.current=fitRevision
    apply(preset())
  },[fitRevision])
  useEffect(()=>{if(gestureActive)transitioning.current=false},[gestureActive])

  useFrame((_,delta)=>{
    if(!transitioning.current||!desired.current||gestureActive)return
    const f=desired.current
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const blend=reduced?1:1-Math.exp(-Math.min(delta,.1)*14)
    camera.position.lerp(f.position,blend);camera.zoom=MathUtils.lerp(camera.zoom,f.zoom,blend)
    const target=controls.current?.target
    if(target)target.lerp(f.target,blend)
    camera.lookAt(target??f.target);camera.updateProjectionMatrix();controls.current?.update()
    if(camera.position.distanceToSquared(f.position)<1e-8&&(!target||target.distanceToSquared(f.target)<1e-8)&&Math.abs(camera.zoom-f.zoom)<1e-4){
      camera.position.copy(f.position);camera.zoom=f.zoom;target?.copy(f.target);camera.lookAt(f.target);camera.updateProjectionMatrix();controls.current?.update();transitioning.current=false;save()
    }
    invalidate()
  })
  const toolEquipped=edit&&(tool!=='select'||Boolean(placement))
  return <OrbitControls key={`${workspaceKey}/${edit?'build':'observe'}`} ref={controls} camera={camera} makeDefault enabled={allowed}
    enablePan enableDamping dampingFactor={.12} mouseButtons={{LEFT:toolEquipped?undefined:MOUSE.ROTATE,MIDDLE:MOUSE.PAN,RIGHT:MOUSE.ROTATE}}
    minDistance={edit?.45:.64} maxDistance={edit?2:1.65} minZoom={.45} maxZoom={2.8}
    minPolarAngle={edit?0:.6} maxPolarAngle={edit?Math.PI/2:1.48} minAzimuthAngle={edit?-Infinity:-.8} maxAzimuthAngle={edit?Infinity:.8}
    rotateSpeed={.45} zoomSpeed={.65}
    onStart={()=>{transitioning.current=false}}
    onChange={()=>{
      if(transitioning.current)return
      const target=controls.current?.target
      if(target){const bounded=target.clone().clamp(new Vector3(-.48,0,-.3),new Vector3(.48,.45,.3));camera.position.add(bounded.clone().sub(target));target.copy(bounded)}
      save();invalidate()
    }}/>
}
