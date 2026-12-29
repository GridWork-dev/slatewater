import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { assetUrl } from "../content/asset-url";
import { BACKINGS, CATALOG, ROOMS, getAsset } from "../content/catalog";
import { COMMISSION, evaluateCommission } from "../content/commission";
import type {
  CareMode,
  SavedWorkspaceSummary,
  SubstrateMaterial,
  Theme,
  Workspace,
  WorkspaceMode,
} from "../domain/types";
import {
  listWorkspaces,
  loadWorkspace,
} from "../persistence/workspaces";
import { GameViewport } from "../rendering/GameViewport";
import { useRenderSettings } from "../state/render-settings";
import {
  getSimulationRunning,
  useWorkspaceStore,
} from "../state/workspace-store";
import { canManipulateScape } from "../state/input-permissions";
import { stepObjectScale } from "../editor/attachments";
import { PhotoJournal } from "./PhotoJournal";
import "./styles.css";

/** The name of the game is written once, in index.html. */
const TITLE = document.title.toUpperCase();

type Station = "catalog" | "project" | "collection" | "settings" | "tanks" | "photos";
type ShelfCategory = "substrate" | "plant" | "hardscape" | "fish";
const stations: Array<{ id: Station; label: string; compact: string }> = [
  { id: "catalog", label: "Scape shelf", compact: "Shelf" },
  { id: "project", label: "Client journal", compact: "Brief" },
  { id: "collection", label: "Species journal", compact: "Species" },
  { id: "tanks", label: "Tanks", compact: "Tanks" },
];
const categories: Array<{
  id: ShelfCategory;
  label: string;
  description: string;
}> = [
  {
    id: "substrate",
    label: "Substrate",
    description: "Shape the ground and choose its material.",
  },
  { id: "plant", label: "Plants", description: "Rooted freshwater species." },
  {
    id: "hardscape",
    label: "Rocks & wood",
    description: "Stone and branching focal pieces.",
  },
  {
    id: "fish",
    label: "Fish",
    description: "Schooling life for the open water.",
  },
];
function elapsed(seconds: number) {
  const m = Math.floor(seconds / 60);
  return m > 59
    ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`
    : `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
function savedAt(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "Saved locally"
    : new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(d);
}
function Thumb({ asset, unlocked }: { asset: (typeof CATALOG)[number]; unlocked: boolean }) {
  if (!unlocked) return <span className="asset-thumb is-unknown" aria-hidden="true">?</span>;
  return (
    <img
      className="asset-thumb"
      src={assetUrl(`/assets/thumbnails/${asset.id}.png`)}
      alt=""
    />
  );
}
function Header({
  eyebrow,
  title,
  close,
}: {
  eyebrow: string;
  title: string;
  close: () => void;
}) {
  return (
    <header className="drawer-header">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
      </div>
      <button
        className="icon-button"
        type="button"
        onClick={close}
        aria-label={`Close ${title}`}
      >
        ×
      </button>
    </header>
  );
}
function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
  );
}

export function AppShell() {
  const workspace = useWorkspaceStore((s) => s.workspace),
    isDirty = useWorkspaceStore((s) => s.isDirty),
    theme = useWorkspaceStore((s) => s.theme),
    profile = useWorkspaceStore((s) => s.profile);
  const screen = useWorkspaceStore((s) => s.screen),
    sessionStarted = useWorkspaceStore((s) => s.sessionStarted),
    uiScale = useWorkspaceStore((s) => s.uiScale);
  const selectedId = useWorkspaceStore((s) => s.selectedId),
    selectedSurface = useWorkspaceStore((s) => s.selectedSurface),
    placementAssetId = useWorkspaceStore((s) => s.placementAssetId),
    interactionMode = useWorkspaceStore((s) => s.interactionMode),
    station = useWorkspaceStore((s) => s.station);
  const manualPaused = useWorkspaceStore((s) => s.manualPaused),
    speed = useWorkspaceStore((s) => s.speed),
    cameraView = useWorkspaceStore((s) => s.cameraView),
    pixelSize = useWorkspaceStore((s) => s.pixelSize),
    editorTool = useWorkspaceStore((s) => s.editorTool),
    brushRadius = useWorkspaceStore((s) => s.brushRadius),
    brushStrength = useWorkspaceStore((s) => s.brushStrength);
  const canEdit = useWorkspaceStore(canManipulateScape);
  const canUndo = useWorkspaceStore((s) => s.canUndo),
    canRedo = useWorkspaceStore((s) => s.canRedo),
    notice = useWorkspaceStore((s) => s.notice),
    gestureActive = useWorkspaceStore((s) => s.gestureActive),
    running = useWorkspaceStore(getSimulationRunning);
  const buildView = useRenderSettings((s) => s.buildView),
    editRoomVisible = useRenderSettings((s) => s.editRoomVisible),
    setBuildView = useRenderSettings((s) => s.setBuildView),
    setEditRoomVisible = useRenderSettings((s) => s.setEditRoomVisible),
    resetCamera = useRenderSettings((s) => s.resetCamera),
    focusCamera = useRenderSettings((s) => s.focusCamera),
    fitCamera = useRenderSettings((s) => s.fitCamera);
  const setName = useWorkspaceStore((s) => s.setName),
    setCareMode = useWorkspaceStore((s) => s.setCareMode),
    loadWorkspaceAndReconcile = useWorkspaceStore((s) => s.loadWorkspaceAndReconcile),
    resetWorkspace = useWorkspaceStore((s) => s.resetWorkspace),
    saveCurrentWorkspace = useWorkspaceStore((s) => s.saveCurrentWorkspace),
    setTheme = useWorkspaceStore((s) => s.setTheme),
    setScreen = useWorkspaceStore((s) => s.setScreen),
    setUiScale = useWorkspaceStore((s) => s.setUiScale),
    setStation = useWorkspaceStore((s) => s.setStation),
    setInteractionMode = useWorkspaceStore((s) => s.setInteractionMode),
    setPlacementAssetId = useWorkspaceStore((s) => s.setPlacementAssetId);
  const selectObject = useWorkspaceStore((s) => s.selectObject),
    selectSubstrate = useWorkspaceStore((s) => s.selectSubstrate),
    setEditorTool = useWorkspaceStore((s) => s.setEditorTool),
    setBrushRadius = useWorkspaceStore((s) => s.setBrushRadius),
    setBrushStrength = useWorkspaceStore((s) => s.setBrushStrength),
    setSubstrateMaterial = useWorkspaceStore((s) => s.setSubstrateMaterial),
    applySubstratePreset = useWorkspaceStore((s) => s.applySubstratePreset);
  const recovery = useWorkspaceStore(s => s.recovery);
  const restoreRecovery = useWorkspaceStore(s => s.restoreRecovery);
  const discardRecovery = useWorkspaceStore(s => s.discardRecovery);
  const transformObject = useWorkspaceStore((s) => s.transformObject),
    removeObject = useWorkspaceStore((s) => s.removeObject),
    duplicateObject = useWorkspaceStore((s) => s.duplicateObject),
    undo = useWorkspaceStore((s) => s.undo),
    redo = useWorkspaceStore((s) => s.redo),
    setEnvironment = useWorkspaceStore((s) => s.setEnvironment),
    setManualPaused = useWorkspaceStore((s) => s.setManualPaused),
    setSpeed = useWorkspaceStore((s) => s.setSpeed),
    setCameraView = useWorkspaceStore((s) => s.setCameraView),
    setPixelSize = useWorkspaceStore((s) => s.setPixelSize),
    tendTank = useWorkspaceStore((s) => s.tendTank),
    completeCommission = useWorkspaceStore((s) => s.completeCommission),
    hydrateProfile = useWorkspaceStore((s) => s.hydrateProfile),
    setNotice = useWorkspaceStore((s) => s.setNotice);
  const [saved, setSaved] = useState<SavedWorkspaceSummary[]>([]),
    [loadId, setLoadId] = useState(""),
    [busy, setBusy] = useState(false),
    [storage, setStorage] = useState("Checking local tanks…"),
    [name, setNameDraft] = useState(workspace.name),
    [category, setCategory] = useState<ShelfCategory>("substrate"),
    [assetSearch, setAssetSearch] = useState(""),
    [startSettings, setStartSettings] = useState(false),
    hydrated = useRef(false);
  const commission = useMemo(() => evaluateCommission(workspace), [workspace]),
    selected = selectedId
      ? (workspace.tank.objects.find((o) => o.id === selectedId) ?? null)
      : null,
    selectedAsset = selected ? getAsset(selected.assetId) : undefined,
    placement = placementAssetId ? getAsset(placementAssetId) : undefined,
    completed = commission.requirements.filter((r) => r.met).length;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.setProperty("--ui-scale", String(uiScale));
  }, [theme, uiScale]);
  useEffect(() => {
    setNameDraft(workspace.name);
  }, [workspace.id, workspace.name]);
  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      void hydrateProfile();
    }
  }, [hydrateProfile]);
  useEffect(() => {
    let live = true;
    void listWorkspaces()
      .then((v) => {
        if (live) {
          setSaved(v);
          setStorage(
            v.length ? "Your saved tanks are ready." : "No saved tanks yet.",
          );
        }
      })
      .catch(
        () =>
          live &&
          setStorage(
            "Local saves are unavailable. Your open draft remains safe.",
          ),
      );
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (canEdit && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (e.key === "Escape") {
        if (station && station !== "catalog") setStation(null);
        else if (placementAssetId) setPlacementAssetId(null);
        else if (selectedId) selectObject(null);
        else if (station) setStation(null);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedId &&
        canEdit
      ) {
        e.preventDefault();
        removeObject(selectedId);
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [
    canEdit,
    interactionMode,
    placementAssetId,
    redo,
    removeObject,
    selectObject,
    selectedId,
    setPlacementAssetId,
    setStation,
    station,
    undo,
  ]);
  useEffect(() => {
    if (selectedSurface === "substrate") setCategory("substrate");
  }, [selectedSurface]);
  const refresh = async () => setSaved(await listWorkspaces());
  const hasUnsavedDraftName = name.trim() !== workspace.name;
  const save = async () => {
    if (busy) return;
    const draft = name.trim();
    if (!draft) {
      setNotice("Tank name cannot be blank.");
      return;
    }
    setBusy(true);
    try {
      if (draft !== workspace.name) setName(draft);
      const id = useWorkspaceStore.getState().workspace.id;
      await saveCurrentWorkspace();
      await refresh();
      setLoadId(id);
      setStorage("Tank saved locally.");
    } catch {
      setStorage("Could not save. Your open draft remains safe.");
    } finally {
      setBusy(false);
    }
  };
  const load = async (id = loadId) => {
    if (
      !id ||
      busy ||
      ((isDirty || hasUnsavedDraftName) &&
        !confirm(
          "Load this tank? Unsaved changes to the open tank will be discarded.",
        ))
    )
      return;
    setBusy(true);
    try {
      const doc = await loadWorkspace(id);
      if (!doc) throw new Error("missing");
      await loadWorkspaceAndReconcile(doc);
      setScreen("play");
      setStorage("Tank loaded. Inactive time was preserved.");
    } catch {
      setStorage("Could not load that tank. This draft remains open.");
    } finally {
      setBusy(false);
    }
  };
  const newTank = (mode: WorkspaceMode) => {
    if (
      busy ||
      ((isDirty || hasUnsavedDraftName) &&
        !confirm(
          "Start a new tank? Unsaved changes to this draft will be discarded.",
        ))
    )
      return;
    resetWorkspace(mode);
    setCategory("substrate");
    setStorage(
      mode === "sandbox"
        ? "Fresh sandbox tank ready."
        : "Fresh client tank ready.",
    );
  };
  const choose = (id: string) => {
    selectObject(null);
    setPlacementAssetId(id);
  };
  const drag = (e: DragEvent<HTMLElement>, id: string) => {
    e.dataTransfer.setData("application/x-aquascape-asset", id);
    e.dataTransfer.effectAllowed = "copy";
    setPlacementAssetId(id);
  };
  const open = (value: Station) => {
    setPlacementAssetId(null);
    if (value === "catalog") setInteractionMode("edit");
    setStation(station === value ? null : value);
  };
  const isUnlocked = (asset: (typeof CATALOG)[number]) =>
    workspace.mode === "sandbox" ||
    !asset.locked ||
    profile.unlockedAssetIds.includes(asset.id);
  const drawer = () => {
    if (!station) return null;
    if (station === "photos") return <PhotoJournal close={() => setStation(null)} />;
    if (station === "catalog") {
      const active = categories.find((c) => c.id === category)!;
      const assets =
        category === "substrate"
          ? []
          : CATALOG.filter((a) => a.category === category && (isUnlocked(a) ? `${a.name} ${a.scientificName ?? ""}` : "").toLowerCase().includes(assetSearch.trim().toLowerCase()));
      return (
        <aside className="station-drawer shelf-drawer">
          <Header
            eyebrow="WORKBENCH SUPPLIES"
            title="Scape shelf"
            close={() => {
              setPlacementAssetId(null);
              setEditorTool("select");
              setStation(null);
            }}
          />
          <div className="shelf-tabs" role="tablist">
            {categories.map((c) => (
              <button
                type="button"
                role="tab"
                aria-selected={category === c.id}
                className={category === c.id ? "is-active" : ""}
                key={c.id}
                onClick={() => {
                  setCategory(c.id);
                  setPlacementAssetId(null);
                  if (c.id === "substrate") {
                    selectSubstrate();
                  } else {
                    setEditorTool("select");
                  }
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <p className="drawer-intro">{active.description}</p>
          {category !== "substrate" && <label className="catalog-search">Find an item<input type="search" placeholder="Name or species" value={assetSearch} onChange={e => setAssetSearch(e.target.value)} /></label>}
          {category === "substrate" ? (
            <Substrate
              material={workspace.tank.substrate.material}
              tool={editorTool}
              radius={brushRadius}
              strength={brushStrength}
              selected={selectedSurface === "substrate"}
              select={selectSubstrate}
              materialChange={setSubstrateMaterial}
              toolChange={setEditorTool}
              radiusChange={setBrushRadius}
              strengthChange={setBrushStrength}
              preset={applySubstratePreset}
            />
          ) : (
            <div className="asset-card-grid">
              {assets.length === 0 && <p className="empty-state">No items match. Try a different name or category.</p>}
              {assets.map((asset) => {
                const unlocked = isUnlocked(asset);
                return (
                  <article
                    className={`asset-card${unlocked ? "" : " is-locked"}${placementAssetId === asset.id ? " is-equipped" : ""}`}
                    key={asset.id}
                    draggable={unlocked}
                    onDragStart={
                      unlocked ? (e) => drag(e, asset.id) : undefined
                    }
                    onDragEnd={() => setPlacementAssetId(null)}
                  >
                    <Thumb asset={asset} unlocked={unlocked} />
                    <div>
                      <strong>{unlocked ? asset.name : "Undiscovered"}</strong>
                      <em>
                        {unlocked
                          ? asset.scientificName ??
                            (asset.category === "hardscape"
                              ? "Hardscape"
                              : "Freshwater fish")
                          : "Complete the client project"}
                      </em>
                    </div>
                    <button
                      type="button"
                      disabled={!unlocked}
                      aria-pressed={placementAssetId === asset.id}
                      aria-label={unlocked ? `${placementAssetId === asset.id ? "Placing" : "Place"} ${asset.name}` : "Locked plant"}
                      onClick={() => choose(asset.id)}
                    >
                      {unlocked ? placementAssetId === asset.id ? "Selected" : "Place" : "Locked"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </aside>
      );
    }
    if (station === "project")
      return (
        <Client
          workspace={workspace}
          commission={commission}
          completed={completed}
          close={() => setStation(null)}
          onClaim={() => {
            if (!busy) {
              setBusy(true);
              void completeCommission()
                .then(refresh)
                .catch(() => setStorage("Could not refresh saved tanks."))
                .finally(() => setBusy(false));
            }
          }}
        />
      );
    if (station === "collection")
      return (
        <aside className="station-drawer">
          <Header
            eyebrow="COLLECTION"
            title="Species journal"
            close={() => setStation(null)}
          />
          <p className="drawer-intro">
            Real species and useful materials recorded for studio work.
          </p>
          <div className="journal-grid">
            {CATALOG.map((asset) => {
              const unlocked = isUnlocked(asset);
              return (
                <article
                  className={`journal-card${unlocked ? "" : " is-locked"}`}
                  key={asset.id}
                >
                  <Thumb asset={asset} unlocked={unlocked} />
                  <strong>{unlocked ? asset.name : "Undiscovered"}</strong>
                  <span>
                    {unlocked
                      ? (asset.scientificName ?? "Hardscape material")
                      : "Complete a client project"}
                  </span>
                </article>
              );
            })}
          </div>
          <p className="section-label">
            DELIVERED PROJECTS · {profile.portfolio.length}
          </p>
          {profile.portfolio.length ? (
            <ul className="portfolio-list">
              {profile.portfolio.map((e) => (
                <li key={`${e.workspaceId}-${e.completedAt}`}>
                  <span>{e.name}</span>
                  <b>{e.bonus ? "Bonus" : "Delivered"}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">
              Client tanks you deliver will be recorded here.
            </p>
          )}
        </aside>
      );
    if (station === "tanks")
      return (
        <aside className="station-drawer">
          <Header
            eyebrow="LOCAL TANKS"
            title="Your tanks"
            close={() => setStation(null)}
          />
          <label className="field-label">
            Open tank name
            <input
              value={name}
              maxLength={100}
              disabled={busy}
              onChange={(e) => setNameDraft(e.currentTarget.value)}
            />
          </label>
          <button
            className="primary-action full-action"
            type="button"
            disabled={busy}
            onClick={() => void save()}
          >
            Save tank
          </button>
          <p className="section-label">SAVED TANKS</p>
          <div className="saved-list">
            {saved.length ? (
              saved.map((item) => (
                <button
                  className={loadId === item.id ? "is-active" : ""}
                  type="button"
                  key={item.id}
                  onClick={() => setLoadId(item.id)}
                >
                  <strong>{item.name || "Untitled tank"}</strong>
                  <span>
                    {item.mode === "studio" ? "Client tank" : "Sandbox"} ·{" "}
                    {savedAt(item.updatedAt)}
                  </span>
                </button>
              ))
            ) : (
              <p className="empty-state">Your saved tanks will appear here.</p>
            )}
          </div>
          <button
            className="full-action"
            type="button"
            disabled={busy || !loadId}
            onClick={() => void load()}
          >
            Load selected tank
          </button>
          <div className="new-tank-row">
            <button type="button" onClick={() => newTank("studio")}>
              New client tank
            </button>
            <button type="button" onClick={() => newTank("sandbox")}>
              New sandbox
            </button>
          </div>
          <p className="storage-message">{storage}</p>
        </aside>
      );
    return (
      <Settings
        theme={theme}
        uiScale={uiScale}
        pixelSize={pixelSize}
        careMode={workspace.careMode}
        room={workspace.environment.roomId}
        backing={workspace.environment.backingId}
        close={() => setStation(null)}
        setTheme={setTheme}
        setScale={setUiScale}
        setPixel={setPixelSize}
        setCareMode={setCareMode}
        environment={setEnvironment}
      />
    );
  };
  if (screen === "start")
    return (
      <main className="start-shell">
        <section className="world-stage" aria-label="Paused aquascape preview">
          <GameViewport />
        </section>
        <div className="start-card">
          <p className="eyebrow">A QUIET FRESHWATER STUDIO</p>
          <h1>{TITLE}</h1>
          <p>
            Build living aquascapes for clients, then tend the tanks you keep.
          </p>
          <p className="start-storage" role="status">
            {storage}
          </p>
          {recovery && <div className="recovery-card">
            <strong>You left without saving</strong>
            <p>{recovery.workspace.name} · {savedAt(recovery.savedAt)}</p>
            <p>This recovery copy is separate from your named tanks. Restoring opens an unsaved draft.</p>
            <div className="recovery-actions">
              <button onClick={() => void restoreRecovery().then(() => setScreen('play'))}>Restore recovery</button>
              <button onClick={() => void discardRecovery()}>Discard recovery</button>
            </div>
          </div>}
          <div className="start-actions">
            {saved[0] && (
              <button
                className="primary-action"
                type="button"
                disabled={busy || !!recovery}
                onClick={() => void load(saved[0].id)}
              >
                Continue latest tank
              </button>
            )}
            {sessionStarted && (
              <button type="button" onClick={() => setScreen("play")}>
                Resume open draft
              </button>
            )}
            <button type="button" disabled={!!recovery} onClick={() => newTank("studio")}>
              New client tank
            </button>
            <button type="button" disabled={!!recovery} onClick={() => newTank("sandbox")}>
              New sandbox
            </button>
            <button
              className="text-action"
              type="button"
              onClick={() => setStartSettings(true)}
            >
              Settings
            </button>
          </div>
          <p className="tested-note">
            Best on a computer with a mouse. It does not fit a phone.
          </p>
        </div>
        {startSettings && (
          <Settings
            theme={theme}
            uiScale={uiScale}
            pixelSize={pixelSize}
            careMode={workspace.careMode}
            room={workspace.environment.roomId}
            backing={workspace.environment.backingId}
            close={() => setStartSettings(false)}
            setTheme={setTheme}
            setScale={setUiScale}
            setPixel={setPixelSize}
            setCareMode={setCareMode}
            environment={setEnvironment}
          />
        )}
      </main>
    );
  return (
    <main className={`app-shell${station === "catalog" ? " shelf-open" : ""}`}>
      <section className="world-stage" aria-label="Aquascape workbench">
        <GameViewport />
      </section>
      <div className="ui-layer">
        <header className="topbar">
          <button
            className="wordmark"
            type="button"
            onClick={() => setScreen("start")}
          >
            <span>{TITLE}</span>
            <small>planted tank studio</small>
          </button>
          <div className="top-actions">
            <button type="button" onClick={() => open("tanks")}>
              {isDirty ? "Save draft" : "Tanks"}
            </button>
            <button type="button" onClick={() => open("settings")}>
              Settings
            </button>
          </div>
        </header>
        <section className="project-chip">
          <span>
            {workspace.mode === "studio" ? "CLIENT PROJECT" : "SANDBOX"}
          </span>
          <strong>
            {workspace.mode === "studio"
              ? COMMISSION.title
              : "Open practice tank"}
          </strong>
          <small>
            {workspace.mode === "studio"
              ? `${completed}/${commission.requirements.length} requirements`
              : "Make your own small world"}
          </small>
        </section>
        <nav className="studio-nav">
          {stations.map((item) => (
            <button
              type="button"
              className={station === item.id ? "is-active" : ""}
              key={item.id}
              onClick={() => open(item.id)}
              aria-label={item.label}
            >
              {item.compact}
            </button>
          ))}
        </nav>
        {drawer()}
        {canEdit && (
          <aside className="object-toolbar">
            <span>
              {selected
                ? `SELECTED · ${selectedAsset?.name ?? "Tank object"}`
                : selectedSurface === "substrate"
                  ? "SUBSTRATE · sculpt surface"
                  : "EDIT MODE · select an object"}
            </span>
            <small>{placement ? `Click in the tank to place ${placement.name} · Esc cancels` : selected ? "Drag to move · changes pause life" : "Select in the tank or choose from the list"}</small>
            {selected && <div>
              <button
                type="button"
                onClick={() =>
                  transformObject(selected.id, {
                    rotation: [
                      selected.rotation[0],
                      selected.rotation[1] - Math.PI / 12,
                      selected.rotation[2],
                    ],
                  })
                }
              >
                Rotate −15°
              </button>
              <button
                type="button"
                onClick={() =>
                  transformObject(selected.id, {
                    rotation: [
                      selected.rotation[0],
                      selected.rotation[1] + Math.PI / 12,
                      selected.rotation[2],
                    ],
                  })
                }
              >
                Rotate +15°
              </button>
              <button
                type="button"
                onClick={() => {
                  transformObject(selected.id, {
                    scale: stepObjectScale(workspace.tank, selected, -0.1),
                  });
                }}
              >
                Scale −
              </button>
              <button
                type="button"
                onClick={() => {
                  transformObject(selected.id, {
                    scale: stepObjectScale(workspace.tank, selected, 0.1),
                  });
                }}
              >
                Scale +
              </button>
              <button
                type="button"
                onClick={() => duplicateObject(selected.id)}
              >
                Duplicate
              </button>
              <button
                className="danger-action"
                type="button"
                onClick={() => removeObject(selected.id)}
              >
                Remove
              </button>
            </div>}
            <details className="object-picker">
              <summary>Tank objects · {workspace.tank.objects.length}</summary>
              <div>
                {workspace.tank.objects.length ? workspace.tank.objects.map((object) => (
                  <button
                    className={object.id === selectedId ? "is-active" : ""}
                    type="button"
                    key={object.id}
                    onClick={() => selectObject(object.id)}
                  >
                    {getAsset(object.assetId)?.name ?? "Tank object"}
                  </button>
                )) : <p className="empty-state">Place an item from Shelf to begin.</p>}
              </div>
            </details>
          </aside>
        )}
        <div className="play-controls">
          <div className="segmented">
            <button
              type="button"
              className={interactionMode === "edit" ? "is-active" : ""}
              onClick={() => {
                setInteractionMode("edit");
                setStation("catalog");
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className={interactionMode === "observe" ? "is-active" : ""}
              onClick={() => {
                setPlacementAssetId(null);
                setStation(null);
                setInteractionMode("observe");
              }}
            >
              Observe
            </button>
          </div>
          <button type="button" disabled={!canUndo || !canEdit} onClick={undo}>
            Undo
          </button>
          <button type="button" disabled={!canRedo || !canEdit} onClick={redo}>
            Redo
          </button>
        </div>
        <div className="tank-status">
          {interactionMode === "edit" && <b className="mode-chip">EDIT · PAUSED</b>}
          <button
            className={`play-toggle${running ? " is-running" : ""}`}
            type="button"
            disabled={interactionMode === "edit" || station !== null}
            onClick={() => setManualPaused(!manualPaused)}
          >
            {running ? "Pause" : "Play"}
          </button>
          <strong>{elapsed(workspace.elapsedSeconds)}</strong>
          <span>
            {workspace.care.status} · {Math.round(workspace.care.health)}%
          </span>
          <button type="button" onClick={tendTank}>
            Tend
          </button>
          <div className="speed-buttons">
            {([1, 2, 4] as const).map((v) => (
              <button
                className={speed === v ? "is-active" : ""}
                type="button"
                key={v}
                onClick={() => setSpeed(v)}
              >
                {v}×
              </button>
            ))}
          </div>
        </div>
        {interactionMode === "observe" && !station && <button className="photo-launch" onClick={() => setStation("photos")}>Tank photos</button>}
        <div className={`camera-cluster${interactionMode === "edit" ? " is-build" : ""}`} aria-label="Camera controls">
          {interactionMode === "edit" ? (
            <>
              <span className="camera-label">BUILD VIEW</span>
              {(["angled", "top", "front", "side"] as const).map((view) => (
                <button
                  type="button"
                  disabled={gestureActive || (station !== null && station !== "catalog")}
                  className={buildView === view ? "is-active" : ""}
                  key={view}
                  onClick={() => { setBuildView(view); resetCamera(); }}
                >
                  {view === "angled" ? "Angle" : view[0].toUpperCase() + view.slice(1)}
                </button>
              ))}
              <button
                type="button"
                disabled={gestureActive}
                className={editRoomVisible ? "is-active" : ""}
                onClick={() => setEditRoomVisible(!editRoomVisible)}
              >
                Room
              </button>
              <button
                type="button"
                disabled={gestureActive}
                onClick={resetCamera}
              >
                Reset
              </button>
              <button
                type="button"
                disabled={gestureActive || !selected}
                onClick={() => selected && focusCamera(selected.id)}
              >
                Focus
              </button>
              <button
                type="button"
                disabled={gestureActive}
                onClick={fitCamera}
              >
                Fit
              </button>
              <small className="camera-hint">Right drag orbit · middle drag pan</small>
            </>
          ) : (
            <>
              <button
                type="button"
                className={cameraView === "perspective" ? "is-active" : ""}
                title="Reset to three-quarter view"
                onClick={() => { setCameraView("perspective"); resetCamera(); }}
              >
                3/4
              </button>
              <button
                type="button"
                className={cameraView === "front" ? "is-active" : ""}
                title="Reset to front view"
                onClick={() => { setCameraView("front"); resetCamera(); }}
              >
                Front
              </button>
            </>
          )}
        </div>
        {workspace.care.status !== "healthy" && (
          <p
            className={`care-warning care-${workspace.care.status}`}
            role="status"
          >
            {workspace.care.status === "lost"
              ? "This tank has been lost. Start a new tank from Tanks."
              : workspace.care.status === "sick"
                ? "Plants and fish are sick. Tend the tank now."
                : "Care is needed. Tend the tank to restore its health."}
          </p>
        )}
        {notice && <div className="toast">{notice}</div>}
      </div>
    </main>
  );
}

interface SubstrateProps {
  material: SubstrateMaterial;
  tool: "select" | "raise" | "lower" | "smooth";
  radius: number;
  strength: number;
  selected: boolean;
  select(): void;
  materialChange(material: SubstrateMaterial): void;
  toolChange(tool: "select" | "raise" | "lower" | "smooth"): void;
  radiusChange(radius: number): void;
  strengthChange(strength: number): void;
  preset(preset: "flat" | "slope" | "mound"): void;
}

function Substrate(p: SubstrateProps) {
  return (
    <div className="substrate-controls">
      <button
        className={p.selected ? "primary-action" : ""}
        type="button"
        onClick={p.select}
      >
        Select substrate
      </button>
      <p className="section-label">MATERIAL</p>
      <div className="segmented full-width">
        {(["sand", "gravel", "soil"] as const).map((v) => (
          <button
            type="button"
            className={p.material === v ? "is-active" : ""}
            key={v}
            onClick={() => p.materialChange(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <p className="section-label">SCULPT</p>
      <div className="segmented full-width">
        {(["raise", "lower", "smooth"] as const).map((v) => (
          <button
            type="button"
            className={p.tool === v ? "is-active" : ""}
            key={v}
            onClick={() => p.toolChange(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <label className="range-label">
        Brush size <output>{Math.round(p.radius * 1000)} mm</output>
        <input
          type="range"
          min=".02"
          max=".11"
          step=".005"
          value={p.radius}
          onChange={(e) => p.radiusChange(e.currentTarget.valueAsNumber)}
        />
      </label>
      <label className="range-label">
        Brush strength <output>{Math.round(p.strength * 1000)} mm</output>
        <input
          type="range"
          min=".002"
          max=".02"
          step=".001"
          value={p.strength}
          onChange={(e) => p.strengthChange(e.currentTarget.valueAsNumber)}
        />
      </label>
      <p className="section-label">STARTING SHAPE</p>
      <div className="preset-row">
        {(["flat", "slope", "mound"] as const).map((v) => (
          <button type="button" key={v} onClick={() => p.preset(v)}>
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}
interface ClientProps {
  workspace: Workspace;
  commission: ReturnType<typeof evaluateCommission>;
  completed: number;
  close(): void;
  onClaim(): void;
}

function Client({
  workspace,
  commission,
  completed,
  close,
  onClaim,
}: ClientProps) {
  if (workspace.mode === "sandbox")
    return (
      <aside className="station-drawer">
        <Header eyebrow="OPEN PRACTICE" title="Client journal" close={close} />
        <p className="drawer-intro">
          Sandbox tanks have every species available. Start a client tank from
          Tanks when you want a brief and a portfolio entry.
        </p>
      </aside>
    );
  return (
    <aside className="station-drawer">
      <Header
        eyebrow={COMMISSION.client.toUpperCase()}
        title="Client journal"
        close={close}
      />
      <p className="drawer-intro">{COMMISSION.description}</p>
      <div className="journal-progress">
        <strong>
          {completed} of {commission.requirements.length}
        </strong>
        <span>requirements complete</span>
      </div>
      <ul className="requirement-list">
        {commission.requirements.map((r) => (
          <li className={r.met ? "is-met" : ""} key={r.id}>
            <b>{r.met ? "✓" : "○"}</b>
            <span>{r.label}</span>
            <em>
              {Math.min(r.current, r.target)}/{r.target}
            </em>
          </li>
        ))}
      </ul>
      <div className={`bonus-row${commission.bonus.met ? " is-met" : ""}`}>
        <span>OPTIONAL BONUS</span>
        <strong>{commission.bonus.label}</strong>
      </div>
      <div className="maturation-objective">
        <strong>Optional · watch your planting settle</strong>
        <p>Keep growing for 10 active minutes, then compare a new photo with your baseline. Your delivery does not need to wait.</p>
        <progress aria-label="Optional maturation" value={Math.min(600, workspace.elapsedSeconds)} max={600} />
        <span>{Math.min(10, Math.floor(workspace.elapsedSeconds / 60))}/10 active minutes</span>
        <button onClick={() => { const state = useWorkspaceStore.getState(); state.setInteractionMode('observe'); state.setStation('photos') }}>Open tank photos</button>
      </div>
      <div className="drawer-action">
        <button
          type="button"
          className="primary-action full-action"
          disabled={!commission.ready || workspace.commission.completed}
          onClick={onClaim}
        >
          {workspace.commission.completed
            ? "Delivered"
            : `Deliver · ${COMMISSION.reward}`}
        </button>
      </div>
    </aside>
  );
}
interface SettingsProps {
  theme: Theme;
  uiScale: 1 | 1.15 | 1.3;
  pixelSize: 2 | 3 | 4;
  careMode: CareMode;
  room: string;
  backing: string;
  close(): void;
  setTheme(theme: Theme): void;
  setScale(scale: 1 | 1.15 | 1.3): void;
  setPixel(size: 2 | 3 | 4): void;
  setCareMode(mode: CareMode): void;
  environment(partial: Partial<Workspace["environment"]>): void;
}

function Settings(p: SettingsProps) {
  const quality = useRenderSettings((s) => s.quality);
  const setQuality = useRenderSettings((s) => s.setQuality);
  return (
    <aside className="station-drawer settings-drawer">
      <Header eyebrow="STUDIO" title="Settings" close={p.close} />
      <section>
        <p className="section-label">INTERFACE SIZE</p>
        <div className="segmented full-width">
          {([1, 1.15, 1.3] as const).map((v) => (
            <button
              type="button"
              key={v}
              className={p.uiScale === v ? "is-active" : ""}
              onClick={() => p.setScale(v)}
            >
              {v === 1 ? "Standard" : v === 1.15 ? "Large" : "Largest"}
            </button>
          ))}
        </div>
      </section>
      <section>
        <p className="section-label">PIXEL SIZE</p>
        <div className="segmented full-width">
          {([2, 3, 4] as const).map((v) => (
            <button
              type="button"
              key={v}
              className={p.pixelSize === v ? "is-active" : ""}
              onClick={() => p.setPixel(v)}
            >
              {v}px
            </button>
          ))}
        </div>
      </section>
      <section>
        <p className="section-label">RENDER DETAIL</p>
        <div className="segmented full-width">
          <button type="button" className={quality === 'standard' ? 'is-active' : ''} onClick={() => setQuality('standard')}>Standard</button>
          <button type="button" className={quality === 'reduced' ? 'is-active' : ''} onClick={() => setQuality('reduced')}>Reduced effects</button>
        </div>
        <p className="drawer-intro">Reduced effects soften shadows and remove environment reflections. Pixel size stays as you choose.</p>
      </section>
      <section>
        <p className="section-label">THEME</p>
        <div className="segmented full-width">
          <button
            className={p.theme === "light" ? "is-active" : ""}
            type="button"
            onClick={() => p.setTheme("light")}
          >
            Cream
          </button>
          <button
            className={p.theme === "dark" ? "is-active" : ""}
            type="button"
            onClick={() => p.setTheme("dark")}
          >
            Ink
          </button>
        </div>
      </section>
      <section>
        <p className="section-label">CARE MODE</p>
        <div className="segmented full-width">
          <button
            className={p.careMode === "relaxed" ? "is-active" : ""}
            type="button"
            onClick={() => p.setCareMode("relaxed")}
          >
            Relaxed
          </button>
          <button
            className={p.careMode === "aquarist" ? "is-active" : ""}
            type="button"
            onClick={() => p.setCareMode("aquarist")}
          >
            Aquarist
          </button>
        </div>
      </section>
      <section>
        <p className="section-label">ROOM</p>
        <div className="choice-grid">
          {ROOMS.map((v) => (
            <button
              className={p.room === v.id ? "is-active" : ""}
              type="button"
              key={v.id}
              onClick={() => p.environment({ roomId: v.id })}
            >
              {v.name}
            </button>
          ))}
        </div>
      </section>
      <section>
        <p className="section-label">TANK BACKING</p>
        <div className="choice-grid">
          {BACKINGS.map((v) => (
            <button
              className={p.backing === v.id ? "is-active" : ""}
              type="button"
              key={v.id}
              onClick={() => p.environment({ backingId: v.id })}
            >
              {v.name}
            </button>
          ))}
        </div>
      </section>
    </aside>
  );
}
