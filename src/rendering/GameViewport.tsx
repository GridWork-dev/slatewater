import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  DoubleSide,
  EdgesGeometry,
  PCFShadowMap,
  SRGBColorSpace,
  type ShaderMaterial,
} from "three";
import { PhotoCapture } from "./PhotoCapture";
import { CameraRig } from "./CameraRig";
import { EditorInteractions } from "./EditorInteractions";
import { Substrate } from "./Substrate";
import { AssetModel } from "./AssetModel";
import { StudioEnvironment } from "./StudioEnvironment";
import { useGestureDraft } from "../editor/gesture-draft";
import { useRenderSettings } from "../state/render-settings";
import { SimulationDriver } from "./SimulationDriver";
import { assetUrl } from "../content/asset-url";
import { BACKINGS, CATALOG, ROOMS } from "../content/catalog";
import {
  getSimulationRunning,
  useWorkspaceStore,
} from "../state/workspace-store";
import "./rendering.css";

class SceneBoundary extends Component<
  { children: ReactNode; retry: () => void },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(error: Error) {
    console.error("Aquarium renderer:", error);
  }
  render() {
    return this.state.error ? (
      <div className="scene-message" role="alert">
        <strong>The aquarium could not load.</strong>
        <p>Check the connection and try again. Your saved tanks are safe.</p>
        <button onClick={this.props.retry}>Reload aquarium</button>
      </div>
    ) : (
      this.props.children
    );
  }
}

function Water({
  width,
  depth,
  height,
}: {
  width: number;
  depth: number;
  height: number;
}) {
  const material = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  useFrame((_, delta) => {
    if (material.current && getSimulationRunning(useWorkspaceStore.getState()))
      material.current.uniforms.uTime.value += Math.min(delta, 0.1);
  });
  return (
    <mesh
      position={[0, height * 0.87, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      raycast={() => null}
    >
      <planeGeometry args={[width - 0.003, depth - 0.003]} />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        side={DoubleSide}
        uniforms={uniforms}
        vertexShader="varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
        fragmentShader={`
          varying vec2 vUv;
          uniform float uTime;
          void main() {
            vec2 uv = vUv - .5;
            float ripples = sin(uv.x * 58.0 + uTime * .65) + sin(uv.y * 81.0 - uTime * .38);
            float rings = sin(length(uv * vec2(1.5, 1.0)) * 105.0 - uTime * .9);
            float highlights = pow(max(0.0, ripples * .34 + rings * .22), 9.0);
            float rim = smoothstep(.31, .49, max(abs(uv.x), abs(uv.y)));
            vec3 color = mix(vec3(.12, .38, .35), vec3(.82, .94, .72), highlights);
            gl_FragColor = vec4(color, .045 + highlights * .16 + rim * .025);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `}
      />
    </mesh>
  );
}

function StudioRoom() {
  const quality = useRenderSettings((s) => s.quality);
  const editRoomVisible = useRenderSettings((s) => s.editRoomVisible);
  const room = useWorkspaceStore((s) => s.workspace.environment.roomId);
  const theme = useWorkspaceStore((s) => s.theme);
  const editing = useWorkspaceStore(
    (s) => s.screen === "play" && s.interactionMode === "edit",
  );
  const roomVisible = !editing || editRoomVisible;
  const palette =
    room === "evening"
      ? {
          wall: "#3c4954",
          desk: "#756450",
          trim: "#26333f",
          light: "#eccb99",
          window: "#667d8a",
        }
      : room === "greenhouse"
        ? {
            wall: "#aebcaa",
            desk: "#ac9877",
            trim: "#728f80",
            light: "#f3e6c8",
            window: "#d3e0c0",
          }
        : {
            wall: "#c9c6b1",
            desk: "#b5a386",
            trim: "#8b9c8b",
            light: "#f6edd6",
            window: "#e4e3c9",
          };
  const setStation = useWorkspaceStore((s) => s.setStation);
  const station = (value: Parameters<typeof setStation>[0]) => {
    const state = useWorkspaceStore.getState();
    if (state.screen === "play" && !state.station && !state.gestureActive) setStation(value);
  };
  return (
    <>
      <color
        attach="background"
        args={[editing && !roomVisible ? (theme === "dark" ? "#14231f" : "#c8d0bd") : palette.wall]}
      />
      <hemisphereLight args={["#e1eddb", "#777a62", 1.7]} />
      <directionalLight
        position={[-1.2, 2, 1]}
        intensity={2.35}
        color={palette.light}
        castShadow
        key={quality}
        shadow-mapSize={quality === 'reduced' ? [512, 512] : [768, 768]}
        shadow-camera-left={-0.78}
        shadow-camera-right={0.78}
        shadow-camera-top={0.72}
        shadow-camera-bottom={-0.24}
        shadow-camera-near={0.1}
        shadow-camera-far={5}
        shadow-bias={-0.0003}
        shadow-normalBias={0.0015}
      />
      <directionalLight
        position={[1, 0.7, -0.5]}
        intensity={0.62}
        color="#a5d2bc"
      />
      {room === "studio" ? <Suspense fallback={null}><StudioEnvironment visible={roomVisible} /></Suspense> : roomVisible && <group>
      <mesh position={[0, -0.045, 0]} receiveShadow>
        <boxGeometry args={[1.35, 0.065, 0.8]} />
        <meshStandardMaterial color={palette.desk} roughness={0.95} />
      </mesh>
      <mesh position={[0, -0.086, 0.37]}>
        <boxGeometry args={[1.36, 0.028, 0.03]} />
        <meshStandardMaterial color="#857657" />
      </mesh>
      <mesh position={[0, 0.7, -0.58]} receiveShadow>
        <planeGeometry args={[6, 3]} />
        <meshStandardMaterial color={palette.wall} />
      </mesh>
      <mesh position={[-0.61, 0.43, -0.564]}>
        <boxGeometry args={[0.36, 0.52, 0.013]} />
        <meshStandardMaterial color={palette.trim} />
      </mesh>
      <mesh position={[-0.61, 0.43, -0.551]}>
        <planeGeometry args={[0.326, 0.48]} />
        <meshBasicMaterial color={palette.window} />
      </mesh>
      <mesh position={[-0.61, 0.43, -0.535]}>
        <boxGeometry args={[0.012, 0.49, 0.015]} />
        <meshStandardMaterial color={palette.trim} />
      </mesh>
      <mesh position={[-0.61, 0.43, -0.534]}>
        <boxGeometry args={[0.33, 0.012, 0.016]} />
        <meshStandardMaterial color={palette.trim} />
      </mesh>
      <group
        position={[0.44, -0.004, 0.12]}
        rotation={[0, -0.16, 0]}
        onClick={(event) => {
          event.stopPropagation();
          station("project");
        }}
      >
        <mesh castShadow>
          <boxGeometry args={[0.13, 0.013, 0.17]} />
          <meshStandardMaterial color="#526e57" />
        </mesh>
        <mesh position={[0, 0.008, 0]}>
          <boxGeometry args={[0.113, 0.008, 0.147]} />
          <meshStandardMaterial color="#e9dfbd" />
        </mesh>
        <mesh position={[0.015, 0.014, -0.035]}>
          <boxGeometry args={[0.07, 0.002, 0.026]} />
          <meshStandardMaterial color="#a7b796" />
        </mesh>
        <mesh position={[0.015, 0.015, 0.004]}>
          <boxGeometry args={[0.07, 0.002, 0.006]} />
          <meshStandardMaterial color="#99957c" />
        </mesh>
      </group>
      <group
        position={[-0.46, 0.04, -0.04]}
        onClick={(event) => {
          event.stopPropagation();
          station("catalog");
        }}
      >
        <mesh castShadow>
          <cylinderGeometry args={[0.048, 0.034, 0.09, 20]} />
          <meshStandardMaterial color="#a27c57" roughness={1} />
        </mesh>
        <mesh position={[0, 0.047, 0]}>
          <cylinderGeometry args={[0.043, 0.043, 0.005, 20]} />
          <meshStandardMaterial color="#574933" />
        </mesh>
        {Array.from({ length: 7 }, (_, i) => (
          <group key={i} rotation={[0, i * 2.4, 0]}>
            <mesh position={[0.008, 0.105, 0.006]} rotation={[0.1, 0, -0.18]}>
              <cylinderGeometry args={[0.0015, 0.002, 0.12, 6]} />
              <meshStandardMaterial color="#617f43" />
            </mesh>
            <mesh
              position={[0.019, 0.16 + (i % 3) * 0.007, 0]}
              rotation={[0.3, 0, -0.55]}
              scale={[1, 2.8, 0.32]}
            >
              <sphereGeometry args={[0.016, 14, 10]} />
              <meshStandardMaterial color={i % 2 ? "#6e9254" : "#547a48"} />
            </mesh>
          </group>
        ))}
      </group>
      <group
        position={[0.44, 0.07, -0.24]}
        onClick={(event) => {
          event.stopPropagation();
          station("collection");
        }}
      >
        {[
          ["#798975", 0],
          ["#b49b74", 0.036],
          ["#7f8c92", 0.07],
        ].map(([color, x]) => (
          <mesh key={String(x)} position={[Number(x), 0, 0]} castShadow>
            <boxGeometry args={[0.028, 0.17, 0.11]} />
            <meshStandardMaterial color={String(color)} roughness={0.9} />
          </mesh>
        ))}
      </group>
      </group>}
    </>
  );
}

function TankReflections() {
  // A small authored PMREM environment gives glass, wet wood and fish a common
  // highlight source without a continuously rendered reflection capture.
  return (
    <Environment resolution={128} environmentIntensity={0.32}>
      <Lightformer form="rect" intensity={1.8} color="#fff5d6" position={[-1, 1.2, 1]} scale={[2.4, 1.1, 1]} />
      <Lightformer form="rect" intensity={0.7} color="#9fcbb5" position={[1, 0.45, -1]} rotation={[0, Math.PI, 0]} scale={[1.3, 0.8, 1]} />
    </Environment>
  );
}

function ShadowCache() {
  const quality = useRenderSettings((s) => s.quality);
  const { gl, invalidate } = useThree();
  const objects = useWorkspaceStore((s) => s.workspace.tank.objects);
  const heights = useWorkspaceStore((s) => s.workspace.tank.substrate.heights);
  const roomId = useWorkspaceStore((s) => s.workspace.environment.roomId);
  const backingId = useWorkspaceStore((s) => s.workspace.environment.backingId);
  const careStatus = useWorkspaceStore((s) => s.workspace.care.status);
  const editing = useWorkspaceStore((s) => s.screen === "play" && s.interactionMode === "edit");
  const editRoomVisible = useRenderSettings((s) => s.editRoomVisible);
  const growthStep = useWorkspaceStore((s) => Math.floor(s.workspace.elapsedSeconds / 30));
  const { revision: draftRevision } = useGestureDraft();
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    // These selectors retain their references between life ticks, so this
    // effect runs only when a visible shadow caster can have changed.
    gl.shadowMap.needsUpdate = true;
    invalidate();
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [backingId, careStatus, draftRevision, editRoomVisible, editing, gl, growthStep, heights, invalidate, objects, quality, roomId]);
  return null;
}

function EditBounds({ width, height, depth }: { width: number; height: number; depth: number }) {
  const theme = useWorkspaceStore((s) => s.theme);
  const geometry = useMemo(() => {
    const box = new BoxGeometry(width, height, depth);
    const edges = new EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [width, height, depth]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <lineSegments position={[0, height / 2, 0]} geometry={geometry} raycast={() => null} userData={{ editBounds: true }}>
    <lineBasicMaterial color={theme === 'dark' ? '#b4d0b3' : '#526d59'} transparent opacity={0.26} depthWrite={false} />
  </lineSegments>;
}

function Tank() {
  const tank = useWorkspaceStore((s) => s.workspace.tank);
  const backingId = useWorkspaceStore((s) => s.workspace.environment.backingId);
  const selectedId = useWorkspaceStore((s) => s.selectedId);
  const editing = useWorkspaceStore(
    (s) => s.screen === "play" && s.interactionMode === "edit",
  );
  const { widthM: w, depthM: d, heightM: h } = tank;
  const backing =
    BACKINGS.find((b) => b.id === backingId)?.color ??
    "#345047";
  return (
    <group>
      <mesh position={[0, -0.006, 0]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.016, 0.014, d + 0.016]} />
        <meshStandardMaterial color="#344c43" roughness={0.75} />
      </mesh>
      <Substrate />
      {editing && <EditBounds width={w} height={h} depth={d} />}
      <mesh position={[0, h / 2, -d / 2 - 0.002]} receiveShadow>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={backing} roughness={0.9} />
      </mesh>
      {backingId === "river" &&
        Array.from({ length: 9 }, (_, i) => (
          !editing && <mesh
            key={i}
            position={[-w / 2 + 0.025 + (i * w) / 9, h * 0.38, -d / 2 + 0.001]}
            rotation={[0, 0, 0.06 * Math.sin(i)]}
          >
            <planeGeometry
              args={[0.006 + (i % 2) * 0.006, h * (0.3 + (i % 3) * 0.15)]}
            />
            <meshBasicMaterial
              color={i % 2 ? "#466b54" : "#537763"}
              transparent
              opacity={0.55}
            />
          </mesh>
        ))}
      {!editing && [-1, 1].map((side) => (
        <group key={side}>
          <mesh
            position={[(side * w) / 2, h / 2, 0]}
            rotation={[0, side * Math.PI / 2, 0]}
            raycast={() => null}
          >
            <planeGeometry args={[d, h]} />
            <meshPhysicalMaterial
              color="#d9ebe0"
              roughness={0.1}
              transparent
              opacity={0.06}
              depthWrite={false}
            />
          </mesh>
          {[-1, 1].map((end) => (
            <mesh
              key={end}
              position={[(side * w) / 2, h / 2, (end * d) / 2]}
              raycast={() => null}
            >
              <boxGeometry args={[0.002, h, 0.002]} />
              <meshStandardMaterial
                color="#b8d9ce"
                transparent
                opacity={0.58}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      ))}
      {!editing && <mesh position={[0, h / 2, d / 2]} raycast={() => null}>
        <planeGeometry args={[w, h]} />
        <meshPhysicalMaterial
          color="#dfeee8"
          roughness={0.06}
          transparent
          opacity={0.017}
          depthWrite={false}
        />
      </mesh>}
      {!editing && [0, h].map((y) => (
        <group key={y}>
          {[-1, 1].map((sign) => (
            <mesh
              key={sign}
              position={[0, y, (sign * d) / 2]}
              raycast={() => null}
            >
              <boxGeometry args={[w + 0.002, 0.002, 0.002]} />
              <meshStandardMaterial
                color="#b7d6cb"
                transparent
                opacity={0.64}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      ))}
      {!editing && <Water width={w} depth={d} height={h} />}
      {!editing && <mesh position={[0, h + 0.05, 0]} castShadow>
        <boxGeometry args={[w * 0.8, 0.013, 0.035]} />
        <meshStandardMaterial color="#40534a" metalness={0.2} roughness={0.7} />
      </mesh>}
      {!editing && <mesh position={[0, h + 0.042, 0]}>
        <boxGeometry args={[w * 0.75, 0.002, 0.027]} />
        <meshBasicMaterial color="#f1efc8" />
      </mesh>}
      <pointLight
        position={[0, h + 0.025, 0]}
        intensity={0.2}
        distance={1.2}
        color="#f3f3d4"
      />
      {tank.objects.map((object) => (
        <AssetModel
          key={object.id}
          object={object}
          selected={editing && object.id === selectedId}
        />
      ))}
    </group>
  );
}

function Ready({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

/** React Three Fiber never shows its fallback when a context cannot be created. */
function hasWebGL2(): boolean {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

export function GameViewport() {
  const [supported] = useState(hasWebGL2);
  const quality = useRenderSettings((s) => s.quality);
  const pixelSize = useWorkspaceStore((s) => s.pixelSize);
  const room = useWorkspaceStore((s) => s.workspace.environment.roomId);
  const running = useWorkspaceStore(getSimulationRunning);
  const [feedback, setFeedback] = useState("");
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const markReady = useMemo(() => () => setReady(true), []);
  // A model that is still loading suspends the whole tank, so fetch them all
  // before the player can pick one.
  useEffect(() => {
    if (supported) for (const asset of CATALOG) useGLTF.preload(assetUrl(asset.modelUrl));
  }, [supported]);
  if (!supported)
    return (
      <div className="game-viewport">
        <div className="scene-message" role="alert">
          <strong>The aquarium cannot be drawn here.</strong>
          <p>This game needs a browser with WebGL 2 turned on.</p>
        </div>
      </div>
    );
  return (
    <div
      className="game-viewport"
      data-scene-ready={ready}
      style={{
        background: ROOMS.find((r) => r.id === room)?.color ?? "#c9c6b1",
      }}
    >
      <SimulationDriver />
      <SceneBoundary
        key={attempt}
        retry={() => {
          setReady(false);
          setAttempt((n) => n + 1);
        }}
      >
        <Canvas
          shadows={{ type: PCFShadowMap }}
          frameloop={running ? "always" : "demand"}
          dpr={1 / pixelSize}
          camera={{ position: [0.64, 0.51, 0.9], fov: 35, near: 0.01, far: 15 }}
          gl={{
            antialias: false,
            alpha: false,
            powerPreference: "high-performance",
          }}
          onCreated={({ gl }) => {
            gl.setClearColor("#c9c6b1");
            gl.outputColorSpace = SRGBColorSpace;
            gl.toneMapping = ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.08;
          }}
        >
          <CameraRig />
          <PhotoCapture />
          <ShadowCache />
          {quality === 'standard' && <TankReflections />}
          <StudioRoom />
          <Suspense fallback={null}>
            <Tank />
            <EditorInteractions feedback={setFeedback} />
            <Ready onReady={markReady} />
          </Suspense>
        </Canvas>
        {feedback && (
          <div className="editor-feedback" role="status">
            {feedback}
          </div>
        )}
        {!ready && (
          <div className="scene-loading" role="status">
            Preparing your aquarium…
          </div>
        )}
      </SceneBoundary>
    </div>
  );
}
