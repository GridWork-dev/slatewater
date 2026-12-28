import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Mesh, Plane, Raycaster, Vector2, Vector3, type Object3D } from "three";
import { getAsset } from "../content/catalog";
import type { ScapeObject, Vec3 } from "../domain/types";
import {
  fitPlacement,
  objectBounds,
  validatePlacement,
} from "../editor/placement";
import { getSubstrateHeight } from "../editor/terrain";
import { placementQuery } from '../editor/rapier-placement-query'
import { gestureDraft } from '../editor/gesture-draft'
import { attachToSupport, carryAttachments, detachFromSupport } from '../editor/attachments'
import { useWorkspaceStore, validLayout } from "../state/workspace-store";
import { canManipulateScape } from '../state/input-permissions'
import { AssetModel } from "./AssetModel";

const MIME = "application/x-aquascape-asset";
function entity(node: Object3D): string | null {
  for (let current: Object3D | null = node; current; current = current.parent) {
    if (current.userData.editorGhost) return null;
    if (typeof current.userData.scapeId === "string")
      return current.userData.scapeId;
  }
  return null;
}
function isGhost(node: Object3D) {
  for (let n: Object3D | null = node; n; n = n.parent)
    if (n.userData.editorGhost) return true;
  return false;
}

export function EditorInteractions({
  feedback,
}: {
  feedback: (message: string) => void;
}) {
  const { camera, gl, scene, invalidate } = useThree();
  const [preview, setPreview] = useState<ScapeObject | null>(null);
  const [cursor, setCursor] = useState<Vec3 | null>(null);
  const [queryReady, setQueryReady] = useState(placementQuery.isReady());
  const radius = useWorkspaceStore((s) => s.brushRadius);
  const tool = useWorkspaceStore((s) => s.editorTool);
  const placement = useWorkspaceStore((s) => s.placementAssetId);
  const enabled = useWorkspaceStore(canManipulateScape);
  useEffect(() => { let alive = true; void placementQuery.ready().then(() => { if (alive) setQueryReady(true) }); return () => { alive = false } }, []);
  const active = useRef<{
    pointer: number;
    x: number;
    y: number;
    object: ScapeObject | null;
    offset: Vec3;
    planeY: number;
    supportId: string | null;
    constrainedAxis: 'x' | 'z' | null;
    origin: Vec3;
    moved: boolean;
    valid: boolean;
    last: Vec3 | null;
  } | null>(null);
  useEffect(() => {
    const canvas = gl.domElement;
    const ray = new Raycaster(), pointer = new Vector2();
    const meshes = () => {
      const result: Mesh[] = [];
      scene.updateMatrixWorld(true);
      scene.traverse((node) => {
        if (
          node instanceof Mesh &&
          !isGhost(node) &&
          (node.userData.editorSurface || entity(node))
        )
          result.push(node);
      });
      return result;
    };
    const hit = (x: number, y: number, terrainOnly = false) => {
      const rect = canvas.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom)
        return null;
      pointer.set(
        ((x - rect.left) / rect.width) * 2 - 1,
        (-(y - rect.top) / rect.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
      return (
        ray.intersectObjects(
          meshes().filter(
            (m) => !terrainOnly || m.userData.editorSurface === "substrate",
          ),
          false,
        )[0] ?? null
      );
    };
    const supportHit = (x: number, y: number, movingId: string) => {
      const rect = canvas.getBoundingClientRect(); pointer.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1); ray.setFromCamera(pointer, camera)
      const tank = useWorkspaceStore.getState().workspace.tank
      const isChild = (id: string) => { let node = tank.objects.find((item) => item.id === id); while (node?.supportId) { if (node.supportId === movingId) return true; node = tank.objects.find((item) => item.id === node!.supportId) }; return false }
      return ray.intersectObjects(meshes(), false).find((contact) => {
        const id = entity(contact.object), object = id ? tank.objects.find((item) => item.id === id) : null
        return !!object && id !== movingId && !isChild(id!) && getAsset(object.assetId)?.category === 'hardscape'
      }) ?? null
    }
    const ready = () => {
      const s = useWorkspaceStore.getState();
      return (
        placementQuery.isReady() &&
        canManipulateScape(s)
      );
    };
    const cameraAxis = (): 'x' | 'z' | null => {
      const forward = camera.getWorldDirection(new Vector3())
      if (Math.abs(forward.y) > .2) return null
      return Math.abs(forward.z) >= Math.abs(forward.x) ? 'x' : 'z'
    }
    const placementPoint = (x: number, y: number) => {
      const axis = cameraAxis()
      if (!axis) return hit(x, y, true)?.point ?? null
      const rect = canvas.getBoundingClientRect(); pointer.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1); ray.setFromCamera(pointer, camera)
      // Front retains depth (Z=0 for a new item); side retains X=0. A vertical
      // plane avoids a near-parallel terrain intersection and huge jumps.
      const point = ray.ray.intersectPlane(new Plane(axis === 'x' ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0), 0), new Vector3())
      const tank = useWorkspaceStore.getState().workspace.tank
      return point && Math.abs(point.x) <= tank.widthM / 2 && Math.abs(point.z) <= tank.depthM / 2 && point.y >= 0 && point.y <= tank.heightM ? point : null
    }
    const candidate = (object: ScapeObject, x: number, z: number, visibleHit: ReturnType<typeof hit> = null) => {
      const state = useWorkspaceStore.getState(),
        tank = state.workspace.tank;
      const free = object.supportId ? detachFromSupport(tank, object) : object;
      let supportId: string | null = null;
      const visibleId = visibleHit ? entity(visibleHit.object) : null;
      const visibleSupport = tank.objects.find((item) => item.id === visibleId && item.id !== object.id && getAsset(item.assetId)?.category === 'hardscape');
      // Land the root on the visible surface, not on its projection onto the
      // substrate farther behind the branch.
      if (object.assetId === 'anubias' && visibleSupport && visibleHit) {
        x = visibleHit.point.x;
        z = visibleHit.point.z;
      }
      let next = fitPlacement(tank, {
        ...free,
        position: [x, object.position[1], z],
      });
      const category = getAsset(object.assetId)?.category;
      const base = getSubstrateHeight(tank, next.position[0], next.position[2]);
      let support = base;
      if (category !== "fish") {
        const b = objectBounds(next, false);
        // Rest a broad base on the highest terrain contact, not through a slope.
        for (const dx of [b.min[0] * 0.65, 0, b.max[0] * 0.65])
          for (const dz of [b.min[2] * 0.65, 0, b.max[2] * 0.65])
            support = Math.max(
              support,
              getSubstrateHeight(
                tank,
                next.position[0] + dx,
                next.position[2] + dz,
              ),
            );
        // Only epiphytes seek a support. Moving a rock across a branch remains
        // a guided lift, rather than snapping it onto whichever upper branch a
        // vertical ray happens to meet.
        if (object.assetId === "anubias") {
          // Attachment follows the surface visibly under the cursor. Do not
          // search down from the tank ceiling and steal a remote upper branch.
          const id = visibleHit ? entity(visibleHit.object) : null
          const target = id ? tank.objects.find((item) => item.id === id) : null
          if (target && target.id !== object.id && getAsset(target.assetId)?.category === 'hardscape') {
            support = Math.max(support, visibleHit!.point.y); supportId = target.id
          }
        }
        next = {
          ...next,
          position: [
            next.position[0],
            Math.max(0, support - base),
            next.position[2],
          ],
        };
      } else
        next = {
          ...next,
          position: [
            next.position[0],
            Math.max(
              base + 0.045,
              Math.min(tank.heightM * 0.75, object.position[1] || 0.18),
            ),
            next.position[2],
          ],
        };
      const height =
        objectBounds(next).max[1] +
        next.position[1] +
        (category === "fish" ? 0 : base);
      const original = tank.objects.find((item) => item.id === object.id)
      let supported = supportId ? attachToSupport(tank, next, tank.objects.find((item) => item.id === supportId)!) : next
      // Test the same support relationship that commit will store. This keeps
      // the cursor ghost honest while allowing its chosen contact surface.
      const checked = validatePlacement(tank, supported, object.id);
      next = { ...next, position: checked.object.position };
      supported = supportId ? attachToSupport(tank, next, tank.objects.find((item) => item.id === supportId)!) : next
      const updates = original ? new Map([[original.id, supported], ...carryAttachments(tank, original, supported).map((item) => [item.id, item] as const)]) : new Map<string, ScapeObject>()
      const proposed = original ? { ...tank, objects: tank.objects.map((item) => updates.get(item.id) ?? item) } : { ...tank, objects: [...tank.objects, supported] }
      const supportFits = !supportId || (Math.abs(next.position[0] - x) < 1e-6 && Math.abs(next.position[2] - z) < 1e-6);
      const tooHigh = height > tank.heightM * 0.88;
      const valid = checked.valid && supportFits && !tooHigh && validLayout(proposed, tank);
      feedback(
        !checked.valid
          ? checked.notice
          : !supportFits
            ? "Leave room between this plant and the glass"
          : tooHigh
            ? "Too high — choose a lower surface"
          : !valid
            ? "An attached item needs more room"
            : support > base + 0.005
              ? "Surface contact · release to place"
              : "Substrate contact · release to place",
      );
      return { object: next, valid, supportId };
    };
    const fromCatalog = (id: string, x: number, y: number) => {
      const point = placementPoint(x, y);
      if (!point) {
        setPreview(null);
        feedback("Move into the aquarium to place");
        return null;
      }
      const state = useWorkspaceStore.getState();
      const object: ScapeObject = {
        id: "__preview",
        assetId: id,
        position: [
          point.x,
          getAsset(id)?.category === "fish" ? 0.18 : 0,
          point.z,
        ],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        plantedAt: state.workspace.elapsedSeconds,
      };
      const result = candidate(object, point.x, point.z, hit(x, y));
      setPreview(result.object);
      invalidate();
      return result;
    };
    const place = (result: ReturnType<typeof candidate> | null) => {
      if (!result?.valid) return;
      const s = useWorkspaceStore.getState();
      s.beginEditGesture();
      const count = s.workspace.tank.objects.length;
      s.placeObject(result.object.assetId, result.object.position, result.supportId);
      const after = useWorkspaceStore.getState();
      const committed = after.workspace.tank.objects.length > count && after.selectedId
        ? after.commitPlacement(after.selectedId, { ...result.object, id: after.selectedId }, result.supportId)
        : false;
      const notice = useWorkspaceStore.getState().notice;
      if (committed) after.commitEditGesture();
      else after.cancelEditGesture();
      if (committed) after.setPlacementAssetId(null);
      setPreview(null);
      feedback(committed ? "Placed · drag the item to move it" : notice || "Placement cancelled");
    };
    const cancel = () => {
      const a = active.current;
      active.current = null;
      if (a && canvas.hasPointerCapture(a.pointer))
        canvas.releasePointerCapture(a.pointer);
      useWorkspaceStore.getState().cancelEditGesture();
      gestureDraft.clear();
      setPreview(null);
      setCursor(null);
      feedback("");
      invalidate();
    };
    const move = (event: PointerEvent) => {
      if (!ready()) return;
      const state = useWorkspaceStore.getState(),
        a = active.current;
      // Camera navigation remains available with any editor tool equipped.
      // Freeze catalog/brush hover while a secondary or middle drag is active.
      if (!a && (event.buttons & (2 | 4))) return;
      if (state.placementAssetId && !a) {
        fromCatalog(state.placementAssetId, event.clientX, event.clientY);
        return;
      }
      let point = placementPoint(event.clientX, event.clientY);
      if (active.current?.object) {
        const axis = active.current.constrainedAxis
        if (axis) {
          const rect = canvas.getBoundingClientRect(); pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1); ray.setFromCamera(pointer, camera)
          point = ray.ray.intersectPlane(new Plane(axis === 'x' ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0), axis === 'x' ? -active.current.origin[2] : -active.current.origin[0]), new Vector3())
          if (point) { if (axis === 'x') point.z = active.current.origin[2]; else point.x = active.current.origin[0] }
        } else {
          const rect = canvas.getBoundingClientRect(); pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1); ray.setFromCamera(pointer, camera)
          point = ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -active.current.planeY), new Vector3())
        }
      }
      if (state.editorTool !== "select")
        setCursor(point ? [point.x, point.y + 0.002, point.z] : null);
      if (!a || a.pointer !== event.pointerId) return;
      event.stopImmediatePropagation();
      if (!point) {
        a.valid = false;
        feedback("Outside the tank · release to cancel");
        return;
      }
      if (a.object) {
        if (
          Math.hypot(event.clientX - a.x, event.clientY - a.y) < 4 &&
          !a.moved
        )
          return;
        const result = candidate(
          a.object,
          point.x + a.offset[0], point.z + a.offset[2], supportHit(event.clientX, event.clientY, a.object.id),
        );
        a.valid = result.valid;
        a.supportId = result.supportId;
        a.moved = true;
        gestureDraft.setObject(result.object);
      } else {
        a.valid = true;
        const p: Vec3 = [point.x, point.y, point.z];
        const distance = a.last
          ? Math.hypot(p[0] - a.last[0], p[2] - a.last[2])
          : 1;
        if (distance > state.brushRadius * 0.16) {
          state.sculptSubstrate(point.x, point.z);
          a.last = p;
          a.moved = true;
        }
      }
      invalidate();
    };
    const start = (event: PointerEvent) => {
      if (!ready() || event.button !== 0) return;
      const state = useWorkspaceStore.getState();
      if (state.placementAssetId) {
        event.stopImmediatePropagation();
        place(
          fromCatalog(state.placementAssetId, event.clientX, event.clientY),
        );
        return;
      }
      const picked = hit(
        event.clientX,
        event.clientY,
        state.editorTool !== "select",
      );
      if (!picked) return;
      const id = entity(picked.object),
        object = state.workspace.tank.objects.find((o) => o.id === id) ?? null;
      if (!object && state.editorTool === "select") {
        state.selectSubstrate();
        return;
      }
      event.stopImmediatePropagation();
      event.preventDefault();
      if (object) state.selectObject(object.id);
      const p = object ? picked.point : hit(event.clientX, event.clientY, true)?.point ?? picked.point;
      state.beginEditGesture();
      feedback(object ? "Drag to move · Escape cancels" : "Sculpting · release to apply · Escape cancels");
      active.current = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        object,
        planeY: p.y,
        supportId: object?.supportId ?? null,
        constrainedAxis: object ? cameraAxis() : null,
        origin: [p.x, p.y, p.z],
        offset: object
          ? [object.position[0] - p.x, 0, object.position[2] - p.z]
          : [0, 0, 0],
        moved: false,
        valid: true,
        last: null,
      };
      canvas.setPointerCapture(event.pointerId);
      if (!object) {
        state.sculptSubstrate(p.x, p.z);
        active.current.moved = true;
        active.current.last = [p.x, p.y, p.z];
      }
    };
    const end = (event: PointerEvent) => {
      const a = active.current;
      if (!a || a.pointer !== event.pointerId) return;
      event.stopImmediatePropagation();
      active.current = null;
      const inside = document.elementFromPoint(event.clientX, event.clientY) === canvas;
      let committed = true
      if (a.valid && inside) {
        if (a.object && a.moved) {
          const draft = gestureDraft.get().object;
          if (draft) {
            committed = useWorkspaceStore.getState().commitPlacement(a.object.id, draft, a.supportId)
          }
        }
        if (committed) useWorkspaceStore.getState().commitEditGesture(); else useWorkspaceStore.getState().cancelEditGesture()
        feedback(
          !committed ? 'Placement cancelled' : a.moved
            ? "Applied · Undo restores the whole gesture"
            : "Drag to move · rotate and scale in the toolbar",
        );
      } else {
        useWorkspaceStore.getState().cancelEditGesture();
        feedback("Placement cancelled");
      }
      if (canvas.hasPointerCapture(event.pointerId))
        canvas.releasePointerCapture(event.pointerId);
      gestureDraft.clear();
      invalidate();
    };
    const drag = (event: DragEvent) => {
      if (!ready() || !event.dataTransfer?.types.includes(MIME)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      const id = useWorkspaceStore.getState().placementAssetId;
      if (id) fromCatalog(id, event.clientX, event.clientY);
    };
    const drop = (event: DragEvent) => {
      if (!ready()) return;
      const id = event.dataTransfer?.getData(MIME);
      if (!id || !getAsset(id)) return;
      event.preventDefault();
      place(fromCatalog(id, event.clientX, event.clientY));
      useWorkspaceStore.getState().setPlacementAssetId(null);
      setPreview(null);
    };
    const leave = () => {
      if (!active.current) {
        setPreview(null);
        setCursor(null);
        feedback("");
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        cancel();
        useWorkspaceStore.getState().setPlacementAssetId(null);
      }
    };
    const hidden = () => {
      if (document.hidden) cancel();
    };
    canvas.addEventListener("pointerdown", start, true);
    canvas.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", cancel, true);
    canvas.addEventListener("dragover", drag);
    canvas.addEventListener("drop", drop);
    canvas.addEventListener("dragleave", leave);
    canvas.addEventListener("pointerleave", leave);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", hidden);
    const unsubscribe = useWorkspaceStore.subscribe((s, prev) => {
      if (
        (s.screen !== "play" ||
          (s.station && s.station !== "catalog") ||
          s.interactionMode !== "edit" ||
          s.workspace.id !== prev.workspace.id) &&
        active.current
      )
        cancel();
    });
    return () => {
      canvas.removeEventListener("pointerdown", start, true);
      canvas.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", cancel, true);
      canvas.removeEventListener("dragover", drag);
      canvas.removeEventListener("drop", drop);
      canvas.removeEventListener("dragleave", leave);
      canvas.removeEventListener("pointerleave", leave);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", hidden);
      unsubscribe();
    };
  }, [camera, gl, scene, invalidate, feedback]);
  return (
    <group userData={{ editorGhost: true }}>
      {enabled && queryReady && placement && preview && (
        <AssetModel object={preview} selected={false} preview />
      )}
      {enabled && queryReady && tool !== "select" && cursor && (
        <mesh position={cursor} rotation={[-Math.PI / 2, 0, 0]} renderOrder={8}>
          <ringGeometry args={[radius * 0.94, radius, 64]} />
          <meshBasicMaterial
            color={tool === "lower" ? "#efbe88" : "#e5f2b4"}
            transparent
            opacity={0.9}
            depthTest={false}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}
