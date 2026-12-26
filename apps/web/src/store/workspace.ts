// Reactive workspace state, kept in step with the Rust engine. The engine owns the molecule;
// this store holds what the interface shows (summary, selection, tool) and the actions that
// drive the engine, then re-read it.

import { snapshot, type Structure } from "@/lib/structure";
import { create } from "zustand";
import { type Armed, type Selection, type SceneListener, type Tool, ValenceScene, type ViewMode } from "@/canvas/scene";
import { type CamPose, type CustomDef, DEFAULT_STAGE, ELEMENT_ARG, OPS, type Snapshot, type StageSettings } from "@/remote/protocol";
import { type AtomInfo, type BondInfo, type ElementInfo, Engine, type Summary, loadKernel, message, register_element } from "@/wasm/engine";
import { type CustomElement, type LibraryItem, type Title, addToLibrary, listLibrary, loadCustomElements, loadWorkspace, removeFromLibrary, saveCustomElements, saveWorkspace } from "./persist";

export type Panel = null | "settings" | "atlas" | "table" | "lattice" | "present" | "custom" | "orbital";

/**
 * "solo": the workbench (it may also be steering a stage).
 * "stage": the big screen, a clean view that only mirrors what a controller sends.
 */
export type Role = "solo" | "stage";

export interface LatticeState {
  kind: string;
  elA: number;
  elB: number;
  a: number;
  n: number;
  info: { atoms: number; perCell: number; coordination: number; nearest: number; packing: number; density: number; cells: number } | null;
}

export interface OrbitalState {
  kind: "atomic" | "mo";
  n: number;
  l: number;
  m: number;
  offset: number;
  label: string;
  detail: string;
  energies: number[];
  homo: number;
  index: number;
}

interface State {
  ready: boolean;
  bootError: string | null;
  flat: boolean;
  tool: Tool;
  armed: Armed;
  ring: { n: number; aromatic: boolean };
  view: ViewMode;
  structure: Structure | null;
  summary: Summary | null;
  pointGroup: string;
  smiles: string;
  live: { energy: number; settled: boolean };
  selection: Selection;
  atomInfo: AtomInfo | null;
  bondInfo: BondInfo | null;
  twist: { a: number; b: number; angle: number } | null;
  profile: number[] | null;
  notice: { id: number; text: string; kind: "info" | "error" } | null;
  panel: Panel;
  dockOpen: boolean;
  inspectorOpen: boolean;
  /** Side panels hidden: just the molecule. */
  focus: boolean;
  /** Name of an Atlas molecule, kept only while the molecule is still that one. */
  title: Title | null;
  showDipole: boolean;
  latticeOn: boolean;
  lattice: LatticeState;
  orbital: OrbitalState;
  elements: ElementInfo[];
  custom: CustomElement[];
  library: LibraryItem[];
  /** A frozen shape drawn as a ghost, and how far the live one has moved from it. */
  compare: { on: boolean; rmsd: number; dE: number };
  role: Role;
  /** Big-screen settings: edited on the controller, applied on the stage. */
  stage: StageSettings;
  /** Stage only: what just happened (a mechanism step, a ring flip), shown for a moment. */
  narration: { id: number; text: string } | null;
}

export const useWorkspace = create<State>(() => ({
  ready: false,
  bootError: null,
  flat: true,
  tool: "build",
  armed: { kind: "element", z: 6 },
  ring: { n: 6, aromatic: false },
  view: "sticks",
  structure: null,
  summary: null,
  pointGroup: "-",
  smiles: "",
  live: { energy: 0, settled: true },
  selection: { atom: null, bond: null },
  atomInfo: null,
  bondInfo: null,
  twist: null,
  profile: null,
  notice: null,
  panel: null,
  dockOpen: false,
  inspectorOpen: false,
  focus: false,
  title: null,
  showDipole: false,
  latticeOn: false,
  lattice: { kind: "fcc", elA: 29, elB: 17, a: 3.61, n: 2, info: null },
  orbital: { kind: "mo", n: 2, l: 1, m: 0, offset: 0, label: "", detail: "", energies: [], homo: 0, index: 0 },
  elements: [],
  custom: [],
  library: [],
  compare: { on: false, rmsd: -1, dE: 0 },
  role: "solo",
  stage: DEFAULT_STAGE,
  narration: null,
}));

const set = useWorkspace.setState;
const get = useWorkspace.getState;

let scene: ValenceScene | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let noticeId = 0;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

export const getScene = () => scene;

// ---------------------------------------------------------------- mirroring
//
// While the workbench steers a stage, its engine is wrapped: every editing call listed in OPS
// is passed to the mirror after it succeeds, and the stage repeats it on its own engine.
// Interface changes that are not engine calls (view, orbitals, selection) go as actions.

export interface Mirror {
  op(m: string, a: unknown[]): void;
  act(k: string, d?: Record<string, unknown>): void;
  /** The model came to rest (or went flat): the stage snaps to these exact positions. */
  rest(): void;
  camera(p: CamPose): void;
}

let mirror: Mirror | null = null;

export function setMirror(m: Mirror | null) {
  mirror = m;
  scene?.reportCamera(m !== null);
}

const act = (k: string, d?: Record<string, unknown>) => mirror?.act(k, d);

function recording(engine: Engine): Engine {
  const cache = new Map<PropertyKey, unknown>();
  return new Proxy(engine, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v !== "function") return v;
      let f = cache.get(prop);
      if (!f) {
        const name = String(prop);
        const fn = v as (...a: unknown[]) => unknown;
        f = Object.hasOwn(OPS, name)
          ? (...args: unknown[]) => {
              const r = fn.apply(target, args);
              // a refused unfold changes nothing, so there is nothing to repeat
              if (mirror && (name !== "unfold_begin" || r)) mirror.op(name, args);
              return r;
            }
          : fn.bind(target);
        cache.set(prop, f);
      }
      return f;
    },
  });
}

export function notify(text: string, kind: "info" | "error" = "info") {
  const id = ++noticeId;
  set({ notice: { id, text, kind } });
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    if (get().notice?.id === id) set({ notice: null });
  }, kind === "error" ? 6000 : 4200);
}

function guard<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch (e) {
    notify(message(e), "error");
    return undefined;
  }
}

/** Re-read everything the interface shows from the engine. */
export function refresh(atRest = false) {
  if (!scene) return;
  const e = scene.engine;
  const summary = JSON.parse(e.summary()) as Summary;
  const smiles = e.smiles();
  scene.sync();
  let pointGroup = get().pointGroup;
  if (summary.flat || summary.atoms === 0) pointGroup = "-";
  else if (atRest || e.settled()) pointGroup = e.point_group();
  else pointGroup = "…";
  if (!summary.flat) {
    scene.setStereoTags(summary.stereo ?? [], summary.ez ?? []);
    scene.setDipole(get().showDipole);
  } else {
    scene.setStereoTags([], []);
    scene.setDipole(false);
  }
  let title = get().title;
  if (title && summary.formula !== title.formula) title = null;
  if (title && atRest && !summary.flat) {
    // same formula, different handedness or double-bond geometry is another compound
    const stereo = [...(summary.stereo ?? []), ...(summary.ez ?? [])].map((x) => x.label).join("");
    title = title.stereo === undefined || title.stereo === stereo ? { ...title, stereo } : null;
  }
  const compare = get().compare;
  let nextCompare = compare;
  if (compare.on && !summary.flat) {
    const [rmsd, dE] = Array.from(e.compare_reference());
    scene.sync();
    scene.updateGhost();
    nextCompare = { ...compare, rmsd, dE };
  }
  set({
    structure: get().role === "solo" && summary.atoms ? snapshot(scene) : null,
    summary,
    smiles,
    title,
    pointGroup,
    flat: summary.flat,
    live: { energy: summary.energy ?? 0, settled: summary.settled },
    compare: nextCompare,
  });
  refreshSelection();
}

function refreshSelection() {
  if (!scene) return;
  const { selection } = get();
  const e = scene.engine;
  const n = e.atom_count();
  let atomInfo: AtomInfo | null = null;
  let bondInfo: BondInfo | null = null;
  if (selection.atom !== null && selection.atom < n) atomInfo = JSON.parse(e.atom_info(selection.atom)) as AtomInfo | null;
  if (selection.bond && selection.bond[0] < n && selection.bond[1] < n) {
    bondInfo = JSON.parse(e.bond_info(selection.bond[0], selection.bond[1])) as BondInfo | null;
  }
  let profile: number[] | null = null;
  if (bondInfo?.rotatable && !e.is_flat()) profile = Array.from(e.torsion_profile(bondInfo.a, bondInfo.b));
  scene.sync();
  set({ atomInfo, bondInfo, profile });
}

function scheduleSave() {
  // the stage shows someone else's molecule: it must not overwrite this computer's work
  if (get().role === "stage") return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!scene) return;
    const e = scene.engine;
    const flat = e.is_flat();
    void saveWorkspace({ flat, data: flat ? e.smiles() : e.molfile(), savedAt: Date.now(), title: get().title ?? undefined });
  }, 900);
}

const listener: SceneListener = {
  topology: () => {
    refresh();
    scheduleSave();
  },
  selection: (selection) => {
    set({ selection });
    refreshSelection();
    act("select", { atom: selection.atom, bond: selection.bond });
  },
  mode: (flat) => {
    set(flat ? { flat, view: "sticks", twist: null } : { flat });
    // after an unfold the grid layout came from this device's 3D shape: send it exactly
    if (flat) mirror?.rest();
  },
  settled: () => {
    refresh(true);
    scheduleSave();
    mirror?.rest();
  },
  notice: (text, kind) => {
    if (get().role !== "stage") notify(text, kind);
  },
  twist: (twist) => set({ twist }),
  camera: (pose) => mirror?.camera(pose),
};

// ---------------------------------------------------------------- boot

let bootGen = 0;

/**
 * Start the kernel and the viewport. Returns a disposer.
 * Everything asynchronous happens before the engine and scene exist, so two overlapping
 * boots (React strict mode mounts twice in development) can never share or free each
 * other's engine.
 */
export async function boot(container: HTMLElement, tagLayer: HTMLElement, overlay: SVGSVGElement): Promise<() => void> {
  const gen = ++bootGen;
  const stage = get().role === "stage";
  const memory = await loadKernel();
  // the stage starts clean: its element registry must match the controller's, not this
  // computer's own custom elements
  const custom = stage ? [] : await loadCustomElements();
  const library = stage ? [] : await listLibrary();
  const saved = stage ? undefined : await loadWorkspace();
  if (gen !== bootGen) return () => {};

  for (const c of custom) {
    try {
      register_element(c.symbol, c.name, c.mass, c.en, c.valence, c.lonePairs, c.rcov, c.rvdw, c.color, c.metal);
    } catch {
      // a stale entry must not stop the app from starting
    }
  }
  const raw = new Engine();
  const engine = stage ? raw : recording(raw);
  const mine = new ValenceScene(container, tagLayer, overlay, engine, memory, listener);
  scene = mine;
  const s = get();
  mine.setArmed(s.armed);
  if (stage) mine.setPassive();
  mine.reportCamera(mirror !== null);
  set({ elements: mine.elements, custom, library });
  stageZ.clear();

  let restored = false;
  if (saved?.data) {
    restored =
      guard(() => {
        if (saved.flat) engine.load_smiles(saved.data, false);
        else engine.load_molfile(saved.data);
        set({ title: saved.title ?? null });
        return true;
      }) ?? false;
  }
  const firstVisit = !restored;
  if (firstVisit) {
    engine.load_smiles("C1CCOC1", false);
    set({ title: { name: "Tetrahydrofuran", formula: "C4H8O" } });
  }
  mine.touch(false);
  mine.frame(false);
  refresh();
  const tool: Tool = engine.is_flat() ? "build" : "select";
  set({ ready: true, tool });
  mine.setTool(tool);

  // a first visit shows the idea once: the flat drawing folds itself into the real shape
  const opened = engine.version();
  const intro = firstVisit
    ? setTimeout(() => {
        if (scene === mine && engine.version() === opened) fold();
      }, 700)
    : undefined;

  const timer = setInterval(() => {
    const settled = engine.settled();
    const live = get().live;
    if (!settled || !live.settled) set({ live: { energy: engine.energy(), settled } });
  }, 160);

  return () => {
    clearInterval(timer);
    clearTimeout(intro);
    if (saveTimer) clearTimeout(saveTimer);
    mine.dispose();
    if (scene === mine) {
      scene = null;
      set({ ready: false });
    }
    raw.free();
  };
}

// ---------------------------------------------------------------- tools and view

export function setTool(tool: Tool) {
  set({ tool });
  scene?.setTool(tool);
}

export function setArmed(armed: Armed) {
  const flatOnly = get().tool === "ring";
  set({ armed, ...(get().tool !== "build" || flatOnly ? { tool: "build" as Tool } : {}) });
  scene?.setArmed(armed);
  scene?.setTool("build");
}

export function setRing(n: number, aromatic: boolean) {
  set({ ring: { n, aromatic }, tool: "ring" });
  scene?.setRing(n, aromatic);
  scene?.setTool("ring");
}

export function setView(view: ViewMode) {
  if (!scene) return;
  if (view === "orbital") {
    showOrbital({});
    return;
  }
  set({ view, panel: get().panel === "orbital" ? null : get().panel });
  scene.setView(view);
  act("view", { v: view });
}

export function setPanel(panel: Panel) {
  set({ panel: get().panel === panel ? null : panel });
}

export function toggleDipole() {
  const showDipole = !get().showDipole;
  set({ showDipole });
  act("dipole", { on: showDipole });
  if (scene) {
    scene.engine.summary();
    scene.sync();
    scene.setDipole(showDipole);
  }
}

// ---------------------------------------------------------------- loading

/** Load a SMILES string and fold it into 3D. `title` names it when it comes from the Atlas. */
export function loadSmiles(smiles: string, fold = true, title: Title | null = null): boolean {
  if (!scene) return false;
  const s = smiles.trim();
  if (!s) return false;
  leaveLattice();
  const ok = guard(() => {
    scene!.engine.load_smiles(s, false);
    return true;
  });
  if (!ok) return false;
  setTitle(title);
  clearReferenceState();
  scene.select(-1, null);
  scene.touch(false);
  scene.frame(false);
  if (fold) scene.fold();
  else {
    refresh();
    scheduleSave();
  }
  if (fold && get().tool !== "select") setTool("select");
  return true;
}

export function loadMolfile(text: string): boolean {
  if (!scene) return false;
  leaveLattice();
  const model = guard(() => scene!.engine.load_molfile(text));
  if (model === undefined) return false;
  setTitle(null);
  clearReferenceState();
  scene.select(-1, null);
  scene.touch(false);
  scene.frame(false);
  if (!model) scene.fold();
  refresh();
  scheduleSave();
  return true;
}

export function newSketch() {
  if (!scene) return;
  leaveLattice();
  scene.engine.clear();
  clearReferenceState();
  scene.select(-1, null);
  scene.touch(false);
  scene.frame(false);
  refresh();
  scheduleSave();
  setTool("build");
}

export function fold() {
  scene?.fold();
  if (get().tool === "ring" || get().tool === "build") setTool("select");
}

export function unfold() {
  scene?.unfold();
  if (get().tool === "twist" || get().tool === "arrow") setTool("build");
}

export function frame() {
  scene?.frame(true);
  act("frame");
}

function setTitle(title: Title | null) {
  set({ title });
  act("title", { title });
}

/** Load a lossless workspace text (a lesson slide, or a snapshot). */
export function loadState(text: string, title: Title | null = null): boolean {
  if (!scene) return false;
  leaveLattice();
  const ok = guard(() => {
    scene!.engine.import_state(text);
    return true;
  });
  if (!ok) return false;
  setTitle(title);
  set({ compare: { on: false, rmsd: -1, dE: 0 } });
  scene.updateGhost();
  scene.select(-1, null);
  scene.touch(false);
  scene.frame(false);
  refresh();
  scheduleSave();
  setTool(scene.engine.is_flat() ? "build" : "select");
  return true;
}

// ---------------------------------------------------------------- edits

function edit(fn: (e: Engine) => void) {
  if (!scene) return;
  guard(() => fn(scene!.engine));
  scene.touch();
}

export const setCharge = (i: number, q: number) => edit((e) => e.set_charge(i, q));
export const setIsotope = (i: number, a: number) => edit((e) => e.set_isotope(i, a));
export const setBondOrder = (a: number, b: number, order: number) => edit((e) => e.set_bond_order(a, b, order));

export function deleteSelection() {
  if (!scene) return;
  const { selection } = get();
  if (selection.atom !== null) {
    const i = selection.atom;
    scene.select(-1, null);
    edit((e) => e.delete_atom(i));
  } else if (selection.bond) {
    const [a, b] = selection.bond;
    scene.select(-1, null);
    edit((e) => e.set_bond_order(a, b, 0));
  }
}

export function ringFlip(atom: number) {
  if (!scene) return;
  const ok = guard(() => {
    scene!.engine.ring_flip(atom);
    return true;
  });
  if (ok) notify("Flipping the ring: axial and equatorial positions trade places.");
  scene.touch(false);
}

export function dropOnCanvas(x: number, y: number, armed: Armed) {
  scene?.dropAt(x, y, armed);
}

// ---------------------------------------------------------------- orbitals

export function showOrbital(patch: Partial<OrbitalState>, forceAtom?: number) {
  if (!scene) return;
  const e = scene.engine;
  if (e.is_flat()) {
    notify("Fold the sketch into 3D to see orbitals.");
    return;
  }
  const o = { ...get().orbital, ...patch };
  try {
    if (o.kind === "mo") {
      const r = JSON.parse(e.field_mo(o.offset, 52)) as { index: number; homo: number; electrons: number; energies: number[] };
      const rel = r.index - r.homo;
      o.label = rel === 0 ? "HOMO" : rel === 1 ? "LUMO" : rel < 0 ? `HOMO${rel}` : `LUMO+${rel - 1}`;
      const x = r.energies[r.index];
      o.detail = `E = α ${x >= 0 ? "+" : "−"} ${Math.abs(x).toFixed(3)}β, ${r.electrons} π electrons`;
      o.energies = r.energies;
      o.homo = r.homo;
      o.index = r.index;
    } else {
      const sel = get().selection.atom;
      const views = scene!.views;
      let atom = sel ?? -1;
      if (atom < 0) for (let i = 0; i < views.atoms && atom < 0; i++) if (views.elements[i] !== 1) atom = i;
      if (atom < 0) atom = 0;
      if (forceAtom !== undefined) atom = forceAtom;
      orbitalAtom = atom;
      o.l = Math.min(o.l, o.n - 1);
      o.m = Math.max(-o.l, Math.min(o.l, o.m));
      const r = JSON.parse(e.field_atomic(atom, o.n, o.l, o.m, 52)) as { label: string; zeff: number; sym: string };
      o.label = `${r.sym} ${r.label}`;
      o.detail = `Slater effective charge ${r.zeff.toFixed(2)}`;
    }
  } catch (err) {
    // opening the view on a molecule without a pi system is fine: show atomic orbitals
    if (o.kind === "mo" && patch.kind === undefined) showOrbital({ kind: "atomic" });
    else if (o.kind === "mo") notify("This molecule has no π system. Molecular orbitals here need a double bond or an aromatic ring.");
    else notify(message(err), "error");
    return;
  }
  scene.sync();
  scene.showOrbital();
  scene.setView("orbital");
  set({ orbital: o, view: "orbital", panel: get().role === "stage" ? null : "orbital" });
  act("orbital", { kind: o.kind, n: o.n, l: o.l, m: o.m, offset: o.offset, atom: o.kind === "atomic" ? orbitalAtom : null });
}

/** The atom whose atomic orbitals are on show. */
let orbitalAtom: number | null = null;

// ---------------------------------------------------------------- lattices

function leaveLattice() {
  if (get().latticeOn) {
    scene?.showLattice(false);
    set({ latticeOn: false });
    act("lattice", { patch: null });
  }
}

export function setLattice(patch: Partial<LatticeState> | null) {
  if (!scene) return;
  if (patch === null) {
    leaveLattice();
    set({ panel: null });
    return;
  }
  act("lattice", { patch });
  const l = { ...get().lattice, ...patch };
  const grow = patch.n !== undefined || !get().latticeOn || patch.kind !== undefined;
  const ok = guard(() => {
    scene!.engine.lattice_build(l.kind, l.elA, l.elB, l.a, l.n, l.n, l.n);
    return true;
  });
  if (!ok) return;
  l.info = JSON.parse(scene.engine.lattice_info()) as LatticeState["info"];
  if (!get().latticeOn) scene.showLattice(true);
  scene.latticeChanged(l.a, grow);
  set({ lattice: l, latticeOn: true });
}

// ---------------------------------------------------------------- custom elements

export function defineElement(c: CustomElement): boolean {
  if (!scene) return false;
  const ok = guard(() => {
    register_element(c.symbol, c.name, c.mass, c.en, c.valence, c.lonePairs, c.rcov, c.rvdw, c.color, c.metal);
    return true;
  });
  if (!ok) return false;
  const custom = [...get().custom.filter((x) => x.symbol !== c.symbol), c];
  void saveCustomElements(custom);
  scene.loadElements();
  set({ custom, elements: scene.elements });
  const z = scene.elements.find((e) => e.custom && e.sym === c.symbol)?.z;
  if (z !== undefined) act("element", { def: { ...c, z } });
  if (z !== undefined) setArmed({ kind: "element", z });
  notify(`${c.name} (${c.symbol}) is ready on the dock.`);
  return true;
}

// ---------------------------------------------------------------- library and files

export async function saveToLibrary(name: string) {
  if (!scene) return;
  const e = scene.engine;
  const flat = e.is_flat();
  const summary = get().summary;
  await addToLibrary({ name: name.trim() || summary?.formula || "Untitled", formula: summary?.formula ?? "", flat, data: flat ? e.smiles() : e.molfile(), savedAt: Date.now() });
  set({ library: await listLibrary() });
  notify("Saved on this device.");
}

export async function deleteFromLibrary(id: number) {
  await removeFromLibrary(id);
  set({ library: await listLibrary() });
}

export function openLibraryItem(item: LibraryItem) {
  if (item.flat) loadSmiles(item.data, false);
  else loadMolfile(item.data);
  set({ panel: null });
}

export function downloadMol() {
  if (!scene) return;
  const text = scene.engine.molfile();
  const url = URL.createObjectURL(new Blob([text], { type: "chemical/x-mdl-molfile" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${get().summary?.formula || "molecule"}.mol`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------- compare

/** The frozen shape as MOL text, so a stage that joins later can draw the same ghost. */
let referenceMol: string | null = null;

function clearReferenceState() {
  if (!scene) return;
  scene.engine.clear_reference();
  referenceMol = null;
  scene.sync();
  scene.updateGhost();
  set({ compare: { on: false, rmsd: -1, dE: 0 } });
}

export function freezeReference() {
  if (!scene) return;
  if (scene.engine.is_flat()) {
    notify("Fold into 3D before freezing a shape to compare against.");
    return;
  }
  scene.engine.set_reference();
  referenceMol = scene.engine.molfile();
  scene.sync();
  scene.updateGhost();
  set({ compare: { on: true, rmsd: 0, dE: 0 } });
  notify("Shape frozen. The ghost shows it; changes are measured against it.");
}

export function clearReference() {
  clearReferenceState();
}

// ---------------------------------------------------------------- controller side

/** Everything a stage needs to show exactly what this workbench shows. */
export function buildSnapshot(nonce: string): Snapshot | null {
  if (!scene) return null;
  const s = get();
  const e = scene.engine;
  const custom: CustomDef[] = [];
  for (const el of scene.elements) {
    if (!el.custom) continue;
    const c = s.custom.find((x) => x.symbol === el.sym);
    if (c) custom.push({ ...c, z: el.z });
  }
  return {
    nonce,
    state: e.export_state(),
    custom,
    title: s.title,
    view: s.view,
    dipole: s.showDipole,
    lattice: { on: s.latticeOn, kind: s.lattice.kind, elA: s.lattice.elA, elB: s.lattice.elB, a: s.lattice.a, n: s.lattice.n },
    orbital: s.view === "orbital" ? { kind: s.orbital.kind, n: s.orbital.n, l: s.orbital.l, m: s.orbital.m, offset: s.orbital.offset, atom: s.orbital.kind === "atomic" ? orbitalAtom : null } : null,
    selection: s.selection,
    reference: s.compare.on ? referenceMol : null,
    stage: s.stage,
    cam: scene.cameraPose(),
  };
}

/** Exact positions for the stage to snap to, with a fingerprint of the atoms they belong to. */
export function restingPositions(): { xyz: Float32Array; sig: number } | null {
  if (!scene) return null;
  scene.sync();
  const v = scene.views;
  return { xyz: new Float32Array(v.positions), sig: signature(v.elements) };
}

function signature(elements: Uint16Array): number {
  let h = elements.length;
  for (let i = 0; i < elements.length; i++) h = (Math.imul(h, 31) + elements[i]) | 0;
  return h;
}

export function setStage(patch: Partial<StageSettings>) {
  const stage = { ...get().stage, ...patch };
  set({ stage });
  act("stage", { patch });
}

// ---------------------------------------------------------------- stage side

/** Controller element number to this engine's, for custom elements registered in another order. */
const stageZ = new Map<number, number>();
let narrationId = 0;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
/** Positions that arrived while this stage was still animating; applied when it can. */
let pendingRest: { xyz: Float32Array; sig: number; at: number } | null = null;

function narrate(text: string) {
  if (!text) return;
  set({ narration: { id: ++narrationId, text } });
}

function refreshSoon() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    refresh();
  }, 90);
}

function registerCustom(c: CustomDef): number | null {
  try {
    const z = register_element(c.symbol, c.name, c.mass, c.en, c.valence, c.lonePairs, c.rcov, c.rvdw, c.color, c.metal);
    stageZ.set(c.z, z);
    return z;
  } catch {
    return null;
  }
}

const REPLACING = new Set(["clear", "load_smiles", "load_molfile", "import_state"]);

/** Repeat one of the controller's engine calls. Throws when the stage cannot follow. */
export function stageOp(m: string, a: unknown[]) {
  if (!scene) return;
  const e = scene.engine as unknown as Record<string, (...x: unknown[]) => unknown>;
  const args = [...a];
  const zi = ELEMENT_ARG[m];
  if (zi !== undefined) args[zi] = stageZ.get(args[zi] as number) ?? args[zi];
  if (m === "fold") {
    leaveLattice();
    scene.fold();
    return;
  }
  if (m === "unfold_begin") {
    scene.unfold();
    return;
  }
  if (REPLACING.has(m)) {
    leaveLattice();
    scene.select(-1, null);
  }
  const r = m === "curly_arrow" ? scene.flashMechanism(args[0] as number, args[1] as number, () => e[m](...args)) : e[m](...args);
  if (REPLACING.has(m)) {
    if (get().compare.on) set({ compare: { on: false, rmsd: -1, dE: 0 } });
    scene.updateGhost();
    scene.touch(false);
    scene.frame(false);
    refresh();
    return;
  }
  switch (m) {
    case "curly_arrow":
      if (get().stage.narrate && typeof r === "string") narrate(r);
      break;
    case "ring_flip":
      if (get().stage.narrate) narrate("Ring flip: axial and equatorial positions trade places.");
      break;
    case "twist_begin":
      scene.mirrorTwist(args[0] as number, args[1] as number);
      break;
    case "twist_end":
      scene.mirrorTwist(-1, -1);
      break;
    case "set_reference":
    case "set_reference_molfile":
      scene.sync();
      scene.updateGhost();
      set({ compare: { on: true, rmsd: 0, dE: 0 } });
      break;
    case "clear_reference":
      scene.sync();
      scene.updateGhost();
      set({ compare: { on: false, rmsd: -1, dE: 0 } });
      break;
  }
  // drags and twists stream many calls a second: the scene follows the buffers directly and
  // the readouts catch up a moment later
  const busy = m === "drag_to" || m === "twist_set";
  scene.touch(false);
  if (!busy) refreshSoon();
}

export function stageAct(k: string, d: Record<string, unknown>) {
  if (!scene) return;
  switch (k) {
    case "view":
      setView(d.v as ViewMode);
      break;
    case "dipole":
      if (get().showDipole !== d.on) toggleDipole();
      break;
    case "orbital": {
      const atom = typeof d.atom === "number" ? d.atom : undefined;
      showOrbital({ kind: d.kind as "atomic" | "mo", n: d.n as number, l: d.l as number, m: d.m as number, offset: d.offset as number }, atom);
      break;
    }
    case "lattice":
      if (d.patch === null) setLattice(null);
      else {
        const p = { ...(d.patch as Partial<LatticeState>) };
        if (p.elA !== undefined) p.elA = stageZ.get(p.elA) ?? p.elA;
        if (p.elB !== undefined) p.elB = stageZ.get(p.elB) ?? p.elB;
        setLattice(p);
      }
      break;
    case "frame":
      scene.follow(null);
      scene.frame(true);
      break;
    case "select": {
      const n = scene.engine.atom_count();
      const atom = typeof d.atom === "number" && d.atom < n ? d.atom : -1;
      const bond = Array.isArray(d.bond) && d.bond[0] < n && d.bond[1] < n ? (d.bond as [number, number]) : null;
      scene.select(atom, bond);
      break;
    }
    case "title":
      set({ title: (d.title as Title | null) ?? null });
      break;
    case "stage":
      applyStage({ ...get().stage, ...(d.patch as Partial<StageSettings>) });
      break;
    case "element": {
      const z = registerCustom(d.def as CustomDef);
      if (z !== null) {
        scene.loadElements();
        set({ elements: scene.elements });
      }
      break;
    }
  }
}

/** Apply stage settings to this screen (stage side). */
export function applyStage(stage: StageSettings) {
  set({ stage });
  if (!scene) return;
  scene.setStageSurface(stage.ground);
  scene.setTurntable(stage.camera === "turntable", stage.spin);
  // frame the molecule in the space the overlays leave free
  scene.setInsets(stage.title ? 0.16 : 0.07, stage.captionOn && stage.caption.trim() ? 0.25 : stage.readout ? 0.15 : 0.07, stage.details ? 0.1 : 0.05);
  if (stage.camera !== "follow") scene.follow(null);
  scene.setLabels(stage.labels);
  scene.setBeacon(stage.spotlight);
}

/** Replace everything on the stage with the controller's snapshot. */
export function stageSnapshot(snap: Snapshot) {
  if (!scene) return;
  const e = scene.engine;
  let customChanged = false;
  for (const c of snap.custom) if (registerCustom(c) !== null) customChanged = true;
  if (customChanged) {
    scene.loadElements();
    set({ elements: scene.elements });
  }
  leaveLattice();
  scene.select(-1, null);
  e.import_state(snap.state);
  set({ title: snap.title, compare: { on: false, rmsd: -1, dE: 0 } });
  if (snap.reference) {
    try {
      e.set_reference_molfile(snap.reference);
      set({ compare: { on: true, rmsd: 0, dE: 0 } });
    } catch {
      // a reference that no longer matches the molecule is simply not drawn
    }
  }
  scene.sync();
  scene.updateGhost();
  scene.touch(false);
  scene.frame(false);
  pendingRest = null;
  applyStage(snap.stage);
  if (snap.lattice.on) {
    const l = snap.lattice;
    setLattice({ kind: l.kind, elA: stageZ.get(l.elA) ?? l.elA, elB: stageZ.get(l.elB) ?? l.elB, a: l.a, n: l.n });
  } else if (snap.orbital) {
    showOrbital({ kind: snap.orbital.kind, n: snap.orbital.n, l: snap.orbital.l, m: snap.orbital.m, offset: snap.orbital.offset }, snap.orbital.atom ?? undefined);
  } else {
    setView(snap.view);
  }
  if (get().showDipole !== snap.dipole) toggleDipole();
  const n = e.atom_count();
  const sel = snap.selection;
  scene.select(sel.atom !== null && sel.atom < n ? sel.atom : -1, sel.bond && sel.bond[0] < n && sel.bond[1] < n ? sel.bond : null);
  if (snap.cam && snap.stage.camera === "follow") scene.follow(snap.cam);
  refresh();
}

/** Snap to the controller's resting positions, now or as soon as this stage stops animating. */
export function stageRest(xyz: Float32Array, sig: number) {
  pendingRest = { xyz, sig, at: Date.now() };
  tryRest();
}

/** Called on a timer by the stage session. */
export function tryRest() {
  const p = pendingRest;
  if (!p || !scene) return;
  scene.sync();
  const v = scene.views;
  if (v.atoms * 3 !== p.xyz.length || signature(v.elements) !== p.sig) {
    // a different molecule by now: a later correction will match
    pendingRest = null;
    return;
  }
  // let this screen finish its own fold or relaxation first, so the snap is a nudge, not a jump
  if (scene.busyAnimating()) return;
  if (!scene.engine.settled() && Date.now() - p.at < 3000) return;
  pendingRest = null;
  try {
    scene.engine.set_positions(p.xyz);
  } catch {
    return;
  }
  scene.touch(false);
  refreshSoon();
}

export function stageFollow(pose: CamPose) {
  if (get().stage.camera === "follow") scene?.follow(pose);
}

/** The stage keeps the controller's stage settings even before a molecule arrives. */
export function setRole(role: Role) {
  set({ role });
}
