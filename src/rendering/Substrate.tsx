import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  NearestFilter,
  NearestMipmapNearestFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { useWorkspaceStore } from "../state/workspace-store";
import { gestureDraft } from "../editor/gesture-draft";

/** A height grid with side walls. Heights start at zero and are set by the component. */
export function createSubstrateGeometry(columns: number, rows: number, widthM: number, depthM: number) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (let z = 0; z < rows; z++)
    for (let x = 0; x < columns; x++) {
      positions.push(
        (x / (columns - 1) - 0.5) * widthM,
        0,
        (z / (rows - 1) - 0.5) * depthM,
      );
      uvs.push(x / (columns - 1), z / (rows - 1));
      if (z < rows - 1 && x < columns - 1) {
        const a = z * columns + x;
        indices.push(
          a,
          a + columns,
          a + 1,
          a + 1,
          a + columns,
          a + columns + 1,
        );
      }
    }
  const edge: number[] = [];
  for (let x = 0; x < columns; x++) edge.push(x);
  for (let z = 1; z < rows; z++) edge.push(z * columns + columns - 1);
  for (let x = columns - 2; x >= 0; x--) edge.push((rows - 1) * columns + x);
  for (let z = rows - 2; z > 0; z--) edge.push(z * columns);
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i],
      b = edge[(i + 1) % edge.length],
      c = positions.length / 3;
    positions.push(
      positions[a * 3],
      0,
      positions[a * 3 + 2],
      positions[b * 3],
      0,
      positions[b * 3 + 2],
    );
    uvs.push(0, 0, 1, 0);
    // Wound to face out of the tank, so the bed is visible through the glass.
    indices.push(a, b, c, b, c + 1, c);
  }
  const result = new BufferGeometry();
  result.setAttribute("position", new Float32BufferAttribute(positions, 3));
  result.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

export function Substrate() {
  const tank = useWorkspaceStore((s) => s.workspace.tank);
  const { widthM, depthM } = tank;
  const substrate = useSyncExternalStore(gestureDraft.subscribe, () => gestureDraft.get().terrain ?? tank.substrate, () => tank.substrate);
  // Topology remains stable while a brush gesture changes only height samples.
  // Reusing the attributes prevents a new GPU buffer on every sculpt update.
  const geometry = useMemo(() => {
    return createSubstrateGeometry(substrate.columns, substrate.rows, widthM, depthM);
  }, [substrate.columns, substrate.rows, widthM, depthM]);
  useEffect(() => {
    const positions = geometry.getAttribute("position") as Float32BufferAttribute;
    const { columns, rows, heights } = substrate;
    for (let z = 0; z < rows; z++)
      for (let x = 0; x < columns; x++)
        positions.setY(z * columns + x, heights[z * columns + x]);
    // Sidewalls share the grid's top vertices; their additional vertices are
    // the stationary bottom edge at Y=0 and must not follow the brush.
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute("normal");
    if (normals) normals.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }, [geometry, substrate.heights, substrate.columns, substrate.rows]);
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d")!;
    const palette =
      substrate.material === "soil"
        ? ["#4b4034", "#514638", "#584b3c"]
        : substrate.material === "gravel"
          ? ["#85877b", "#929486", "#777b70"]
          : ["#cabb9e", "#c4b595", "#d1c3a6"];
    let seed = 8041;
    context.fillStyle = palette[0];
    context.fillRect(0, 0, canvas.width, canvas.height);
    // Sparse 2–4 pixel marks hold the pixel-art character without turning the
    // entire substrate into per-texel noise at normal camera distance.
    for (let i = 0; i < 230; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const x = seed % 128;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const y = seed % 128;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      context.fillStyle = palette[1 + (seed % (palette.length - 1))];
      context.fillRect(x, y, 2 + (seed & 1), 1 + ((seed >>> 1) & 1));
    }
    const result = new CanvasTexture(canvas);
    result.colorSpace = SRGBColorSpace;
    result.magFilter = NearestFilter;
    // Pixel clusters remain crisp when magnified while nearest mip selection
    // avoids the distance shimmer caused by sampling only the base level.
    result.minFilter = NearestMipmapNearestFilter;
    result.wrapS = result.wrapT = RepeatWrapping;
    result.repeat.set(2, 2);
    return result;
  }, [substrate.material]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh
      geometry={geometry}
      receiveShadow
      userData={{ editorSurface: "substrate" }}
    >
      <meshStandardMaterial map={texture} roughness={1} />
    </mesh>
  );
}
