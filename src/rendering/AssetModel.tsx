import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  type Material,
  Vector3,
} from "three";
import type { ScapeObject } from "../domain/types";
import { getSubstrateHeight } from "../editor/terrain";
import { objectBounds, renderedPlantGrowth } from "../editor/placement";
import { gestureDraft } from "../editor/gesture-draft";
import { detachFromSupport } from "../editor/attachments";
import { assetUrl } from "../content/asset-url";
import { getAsset } from "../content/catalog";
import { plantGrowth } from "../simulation/aquarium";
import {
  getSimulationRunning,
  useWorkspaceStore,
} from "../state/workspace-store";

interface Props {
  object: ScapeObject;
  selected: boolean;
  preview?: boolean;
}

function Model({
  url,
  selected,
  faded = false,
  swimming = false,
  phase = 0,
}: {
  url: string;
  selected: boolean;
  faded?: boolean;
  swimming?: boolean;
  phase?: number;
}) {
  const { gl, invalidate } = useThree();
  const swim = useMemo(() => ({ value: phase }), [phase]);
  useFrame((_, dt) => {
    if (swimming && getSimulationRunning(useWorkspaceStore.getState()))
      swim.value += Math.min(dt, 0.1) * useWorkspaceStore.getState().speed;
  });
  const { scene: original } = useGLTF(url);
  const scene = useMemo(() => {
    const clone = original.clone(true);
    clone.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      // Fish move continuously; putting them in the shadow pass is expensive and
      // makes a cached tank shadow map incorrect. Static scape assets still cast.
      node.castShadow = !swimming && !faded;
      node.receiveShadow = !swimming && !faded;
      const prepare = (source: Material) => {
        const material = source.clone();
        material.userData.baseOpacity = source.opacity;
        material.userData.baseTransparent = source.transparent;
        // Fins and other authored alpha surfaces must not stamp their depth
        // before later transparent layers have been sorted by camera distance.
        // Keep per-object sorting; a global renderOrder would break fish at
        // allowed orbit angles.
        if (source.transparent || source.opacity < 1) {
          material.transparent = true;
          material.depthWrite = false;
        }
        if (material instanceof MeshStandardMaterial) {
          // Keep authored material differences readable: wet fish/glass details
          // can stay smooth, while foliage and stone retain their matte response.
          material.roughness = swimming
            ? Math.min(material.roughness || 0.38, 0.42)
            : Math.max(0.38, material.roughness || 0.72);
          if (swimming) {
            material.onBeforeCompile = (shader) => {
              shader.uniforms.uSwim = swim;
              shader.vertexShader =
                "uniform float uSwim;\n" +
                shader.vertexShader.replace(
                  "#include <begin_vertex>",
                  "#include <begin_vertex>\n transformed.z += sin(uSwim * 11.0 + position.x * 75.0) * smoothstep(0.003, 0.026, -position.x) * 0.003;",
                );
            };
            material.customProgramCacheKey = () => "tetra-tail-v1";
          }
        }
        return material;
      };
      node.material = Array.isArray(node.material)
        ? node.material.map(prepare)
        : prepare(node.material);
    });
    return clone;
  }, [original, swimming, swim]);
  useEffect(() => {
    scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];
      for (const material of materials)
        if (material instanceof MeshStandardMaterial) {
          material.emissive.set(
            selected ? "#628e40" : faded ? "#483326" : "#000000",
          );
          material.emissiveIntensity = selected ? 0.28 : faded ? 0.08 : 0;
          material.transparent =
            faded || Boolean(material.userData.baseTransparent);
          material.opacity = faded
            ? 0.35
            : Number(material.userData.baseOpacity ?? 1);
        }
    });
  }, [scene, selected, faded]);
  useEffect(() => {
    // GLTF resolution is asynchronous. Request one fresh cached shadow map
    // after each visible static asset becomes available.
    if (!swimming && !faded) {
      gl.shadowMap.needsUpdate = true;
      invalidate();
    }
  }, [faded, gl, invalidate, scene, swimming]);
  useEffect(
    () => () => {
      scene.traverse((node) => {
        if (node instanceof Mesh) {
          const materials = Array.isArray(node.material)
            ? node.material
            : [node.material];
          for (const material of materials) material.dispose();
        }
      });
    },
    [scene],
  );
  return <primitive object={scene} dispose={null} />;
}

function Fish({ object, selected }: Props) {
  const groups = useRef<(Group | null)[]>([]);
  const clock = useRef(0);
  const workspaceId = useWorkspaceStore((s) => s.workspace.id);
  const obstacleLayout = useWorkspaceStore((s) => s.workspace.tank.objects);
  const lost = useWorkspaceStore((s) => s.workspace.care.status === "lost");
  const editing = useWorkspaceStore((s) => s.interactionMode === "edit");
  const obstacleCache = useRef<
    { min: Vector3; max: Vector3; center: Vector3 }[]
  >([]);
  const scratch = useMemo(
    () => ({ target: new Vector3(), force: new Vector3(), offset: new Vector3(), ahead: new Vector3() }),
    [],
  );
  const fish = useMemo(
    () =>
      Array.from({ length: 5 }, (_, i) => ({
        position: new Vector3(
          object.position[0] - i * 0.015,
          object.position[1] + Math.sin(i * 2) * 0.008,
          object.position[2] + Math.cos(i * 2.3) * 0.014,
        ),
        velocity: new Vector3(0.018, 0, 0.002),
        heading: 0,
      })),
    [workspaceId, object.position],
  );
  useEffect(() => {
    clock.current = useWorkspaceStore.getState().workspace.elapsedSeconds;
  }, [workspaceId]);
  useEffect(() => {
    const tank = useWorkspaceStore.getState().workspace.tank;
    obstacleCache.current = tank.objects.flatMap((obstacle) => {
      if (getAsset(obstacle.assetId)?.category !== "hardscape") return [];
      const bounds = objectBounds(obstacle, false);
      const ground = getSubstrateHeight(tank, obstacle.position[0], obstacle.position[2]) + obstacle.position[1];
      const min = new Vector3(obstacle.position[0] + bounds.min[0] - 0.018, ground + bounds.min[1] - 0.01, obstacle.position[2] + bounds.min[2] - 0.015);
      const max = new Vector3(obstacle.position[0] + bounds.max[0] + 0.018, ground + bounds.max[1] + 0.022, obstacle.position[2] + bounds.max[2] + 0.015);
      return [{ min, max, center: new Vector3().addVectors(min, max).multiplyScalar(0.5) }];
    });
  }, [workspaceId, obstacleLayout]);
  useFrame((_, delta) => {
    const state = useWorkspaceStore.getState(),
      tank = state.workspace.tank;
    const running = getSimulationRunning(state) && !lost;
    const dt = running ? Math.min(delta, 0.05) * state.speed : 0;
    clock.current += dt;
    fish.forEach((f, i) => {
      const group = groups.current[i];
      if (!group) return;
      let bank = 0;
      if (dt > 0) {
        const t = clock.current * 0.24 + object.position[0] * 9;
        const target = scratch.target.set(
          object.position[0] + Math.sin(t - i * 0.09) * 0.09,
          object.position[1] + Math.sin(t * 1.6 + i * 0.7) * 0.018,
          object.position[2] + Math.cos(t * 0.81 - i * 0.14) * 0.045,
        );
        const force = scratch.force.subVectors(target, f.position).multiplyScalar(1.3);
        for (const other of fish)
          if (other !== f) {
            const offset = scratch.offset.subVectors(f.position, other.position),
              distance = offset.length();
            if (distance < 0.025 && distance > 0.0001)
              force.add(
                offset.multiplyScalar(((0.025 - distance) * 6) / distance),
              );
          }
        for (const obstacle of obstacleCache.current) {
            const { min, max, center } = obstacle;
            const ahead = scratch.ahead.copy(f.position).addScaledVector(f.velocity, 0.7);
            if (
              ahead.x > min.x &&
              ahead.x < max.x &&
              ahead.z > min.z &&
              ahead.z < max.z &&
              ahead.y < max.y &&
              ahead.y > min.y
            ) {
              force.add(
                scratch.offset.set(ahead.x - center.x, 0.035, ahead.z - center.z)
                  .normalize()
                  .multiplyScalar(0.1),
              );
            }
        }
        f.velocity.lerp(
          force.clampLength(0.012, 0.042),
          1 - Math.exp(-dt * 2.4),
        );
        f.position.addScaledVector(f.velocity, dt);
        const margin = 0.055 * Math.max(...object.scale);
        f.position.x = Math.max(
          -tank.widthM / 2 + margin,
          Math.min(tank.widthM / 2 - margin, f.position.x),
        );
        f.position.z = Math.max(
          -tank.depthM / 2 + margin,
          Math.min(tank.depthM / 2 - margin, f.position.z),
        );
        f.position.y = Math.max(
          getSubstrateHeight(tank, f.position.x, f.position.z) + 0.025,
          Math.min(tank.heightM * 0.82, f.position.y),
        );
        const heading = Math.atan2(-f.velocity.z, f.velocity.x);
        const difference = Math.atan2(
          Math.sin(heading - f.heading),
          Math.cos(heading - f.heading),
        );
        f.heading += difference * (1 - Math.exp(-dt * 4));
        bank = Math.min(0.24, Math.max(-0.24, -difference * 0.7));
      }
      group.position.copy(f.position);
      if (editing)
        group.position.set(
          object.position[0] - i * 0.017,
          object.position[1] + Math.sin(i * 2) * 0.008,
          object.position[2] + Math.cos(i * 2.3) * 0.014,
        );
      if (lost)
        group.position.y =
          getSubstrateHeight(tank, group.position.x, group.position.z) + 0.012;
      group.rotation.set(
        lost ? Math.PI : 0,
        editing ? object.rotation[1] : f.heading,
        editing ? 0 : bank,
      );
    });
  });
  const asset = getAsset(object.assetId);
  if (!asset) return null;
  return (
    <group userData={{ scapeId: object.id }}>
      {fish.map((_, i) => (
        <group
          key={i}
          ref={(node) => {
            groups.current[i] = node;
          }}
          scale={
            object.scale.map((n) => n * (1 - i * 0.025)) as [
              number,
              number,
              number,
            ]
          }
        >
          <Model
            url={assetUrl(asset.modelUrl)}
            selected={selected}
            faded={lost}
            swimming={!lost}
            phase={i * 1.7}
          />
        </group>
      ))}
    </group>
  );
}

export const AssetModel = memo(function AssetModel({ object: savedObject, selected, preview = false }: Props) {
  const sourceObject = useSyncExternalStore(gestureDraft.subscribe, () => {
    const draft = gestureDraft.get().object;
    return !preview && draft?.id === savedObject.id ? draft : savedObject;
  }, () => savedObject);
  const supportDraft = useSyncExternalStore(gestureDraft.subscribe, () => savedObject.supportId ? gestureDraft.get().object : null, () => null);
  const terrainDraft = useSyncExternalStore(gestureDraft.subscribe, () => gestureDraft.get().terrain, () => null);
  const canonicalTank = useWorkspaceStore((s) => s.workspace.tank);
  const tank = useMemo(() => ({ ...canonicalTank, substrate: terrainDraft ?? canonicalTank.substrate, objects: supportDraft ? canonicalTank.objects.map((o) => o.id === supportDraft.id ? supportDraft : o) : canonicalTank.objects }), [canonicalTank, supportDraft, terrainDraft]);
  const object = useMemo(() => sourceObject.supportId ? detachFromSupport(tank, sourceObject) : sourceObject, [sourceObject, tank]);
  const group = useRef<Group>(null);
  const phase = useRef(object.position[0] * 30);
  const lost = useWorkspaceStore((s) => s.workspace.care.status === "lost");
  const asset = getAsset(object.assetId);
  useFrame((_, delta) => {
    if (asset?.category !== "plant" || !group.current) return;
    const state = useWorkspaceStore.getState();
    if (getSimulationRunning(state))
      phase.current += Math.min(delta, 0.1) * 0.65;
    group.current.rotation.z =
      object.rotation[2] + Math.sin(phase.current) * 0.013;
    const sway = Math.sin(phase.current) * 0.013;
    const growth = renderedPlantGrowth(tank, object, plantGrowth(state.workspace, object), sway);
    group.current.scale.set(...object.scale.map((value) => value * growth) as [number, number, number]);
  });
  if (!asset) return null;
  if (asset.category === "fish" && !preview)
    return <Fish object={object} selected={selected} />;
  const growth = asset.category === "plant"
    ? renderedPlantGrowth(tank, object, plantGrowth(useWorkspaceStore.getState().workspace, object))
    : 1;
  const scale = object.scale.map((value) => value * growth) as [
    number,
    number,
    number,
  ];
  return (
    <group
      ref={group}
      position={[
        object.position[0],
        object.position[1] +
          (asset.category === "fish"
            ? 0
            : getSubstrateHeight(
                tank,
                object.position[0],
                object.position[2],
              )),
        object.position[2],
      ]}
      rotation={object.rotation}
      scale={scale}
      userData={{ scapeId: object.id, editorGhost: preview }}
    >
      <Model
        url={assetUrl(asset.modelUrl)}
        selected={selected}
        faded={
          preview ||
          (asset.category === "plant" && lost)
        }
      />
      {selected && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.001, 0]}
          raycast={() => null}
        >
          <ringGeometry args={[0.035, 0.038, 48]} />
          <meshBasicMaterial
            color="#e7c46a"
            transparent
            opacity={0.85}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
});
