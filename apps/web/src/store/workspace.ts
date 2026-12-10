// Reactive workspace state, kept in step with the Rust engine. The engine owns the molecule;
// this store holds what the interface shows (summary, selection, tool) and the actions that
// drive the engine, then re-read it.

import { create } from "zustand";
import { type Armed, type Selection, type SceneListener, type Tool, ValenceScene, type ViewMode } from "@/canvas/scene";
import { type AtomInfo, type BondInfo, type ElementInfo, Engine, type Summary, loadKernel, message, register_element } from "@/wasm/engine";
import { type LabPayload, broadcast, decodeLab, inRoom, labFromLocation, labLink } from "./lab";
import { type CustomElement, type LibraryItem, type Title, addToLibrary, listLibrary, loadCustomElements, loadWorkspace, removeFromLibrary, saveCustomElements, saveWorkspace } from "./persist";

export type Panel = null | "atlas" | "table" | "lattice" | "lab" | "custom" | "orbital";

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
  lab: { task: string; hasReference: boolean; rmsd: number; dE: number; from: string; peers: number; submissions: LabPayload[]; incoming: LabPayload | null };
}

export const useWorkspace = create<State>(() => ({
  ready: false,
  bootError: null,
  flat: true,
  tool: "build",
  armed: { kind: "element", z: 6 },
  ring: { n: 6, aromatic: false },
  view: "sticks",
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
  lab: { task: "", hasReference: false, rmsd: -1, dE: 0, from: "", peers: 0, submissions: [], incoming: null },
}));

const set = useWorkspace.setState;
const get = useWorkspace.getState;

let scene: ValenceScene | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let noticeId = 0;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

export const getScene = () => scene;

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
  const lab = get().lab;
  let nextLab = lab;
  if (lab.hasReference && !summary.flat) {
    const [rmsd, dE] = Array.from(e.compare_reference());
    scene.sync();
    scene.updateGhost();
    nextLab = { ...lab, rmsd, dE };
  }
  set({
    summary,
    smiles,
    title,
    pointGroup,
    flat: summary.flat,
    live: { energy: summary.energy ?? 0, settled: summary.settled },
    lab: nextLab,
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
  },
  mode: (flat) => set(flat ? { flat, view: "sticks", twist: null } : { flat }),
  settled: () => {
    refresh(true);
    scheduleSave();
  },
  notice: (text, kind) => notify(text, kind),
  twist: (twist) => set({ twist }),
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
  const memory = await loadKernel();
  const custom = await loadCustomElements();
  const library = await listLibrary();
  const saved = await loadWorkspace();
  const code = labFromLocation();
  let labPayload: LabPayload | null = null;
  if (code) {
    try {
      labPayload = await decodeLab(code);
    } catch (e) {
      notify(message(e), "error");
    }
  }
  if (gen !== bootGen) return () => {};

  for (const c of custom) {
    try {
      register_element(c.symbol, c.name, c.mass, c.en, c.valence, c.lonePairs, c.rcov, c.rvdw, c.color, c.metal);
    } catch {
      // a stale entry must not stop the app from starting
    }
  }
  const engine = new Engine();
  const mine = new ValenceScene(container, tagLayer, overlay, engine, memory, listener);
  scene = mine;
  const s = get();
  mine.setArmed(s.armed);
  set({ elements: mine.elements, custom, library });

  let restored = labPayload ? applyLab(labPayload) : false;
  if (!restored && saved?.data) {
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
    engine.free();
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
}

export function setPanel(panel: Panel) {
  set({ panel: get().panel === panel ? null : panel });
}

export function toggleDipole() {
  const showDipole = !get().showDipole;
  set({ showDipole });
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
  set({ title });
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
  set({ title: null });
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
  if (guard(() => scene!.engine.ring_flip(atom)) !== undefined) notify("Flipping the ring: axial and equatorial positions trade places.");
  scene.touch(false);
}

export function dropOnCanvas(x: number, y: number, armed: Armed) {
  scene?.dropAt(x, y, armed);
}

// ---------------------------------------------------------------- orbitals

export function showOrbital(patch: Partial<OrbitalState>) {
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
  set({ orbital: o, view: "orbital", panel: "orbital" });
}

// ---------------------------------------------------------------- lattices

function leaveLattice() {
  if (get().latticeOn) {
    scene?.showLattice(false);
    set({ latticeOn: false });
  }
}

export function setLattice(patch: Partial<LatticeState> | null) {
  if (!scene) return;
  if (patch === null) {
    leaveLattice();
    set({ panel: null });
    return;
  }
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

// ---------------------------------------------------------------- lab

function clearReferenceState() {
  if (!scene) return;
  scene.engine.clear_reference();
  scene.sync();
  scene.updateGhost();
  set({ lab: { ...get().lab, hasReference: false, rmsd: -1, dE: 0 } });
}

export function freezeReference() {
  if (!scene) return;
  if (scene.engine.is_flat()) {
    notify("Fold into 3D before freezing a reference.");
    return;
  }
  scene.engine.set_reference();
  scene.sync();
  scene.updateGhost();
  set({ lab: { ...get().lab, hasReference: true, rmsd: 0, dE: 0 } });
  notify("Reference frozen. Changes are now measured against it.");
}

export function clearReference() {
  clearReferenceState();
}

export function setLabField(patch: Partial<State["lab"]>) {
  set({ lab: { ...get().lab, ...patch } });
}

function payload(withReference: boolean): LabPayload | null {
  if (!scene || scene.engine.is_flat() || scene.engine.atom_count() === 0) return null;
  const lab = get().lab;
  const p: LabPayload = { v: 1, task: lab.task, mol: scene.engine.molfile(), energy: scene.engine.energy() };
  if (lab.from) p.from = lab.from;
  if (withReference && referenceMol) p.ref = referenceMol;
  return p;
}

let referenceMol: string | null = null;

/** Instructor: freeze the current state and produce a link (and broadcast it when in a room). */
export async function shareLab(): Promise<string | null> {
  const p = payload(false);
  if (!p) {
    notify("Fold a molecule into 3D first.");
    return null;
  }
  referenceMol = p.mol;
  freezeReference();
  if (inRoom()) await broadcast("state", p);
  return labLink(p);
}

/** Student: package the current geometry (with the frozen reference) to send back. */
export async function submitLab(): Promise<string | null> {
  const p = payload(true);
  if (!p) return null;
  if (inRoom()) await broadcast("submission", p);
  return labLink(p);
}

/** Load a lab payload: the molecule to work on, measured against its frozen reference. */
function applyLab(p: LabPayload): boolean {
  if (!scene) return false;
  const e = scene.engine;
  leaveLattice();
  const ok = guard(() => {
    // work on the sender's geometry, measured against the frozen reference (for a fresh
    // task the starting geometry is its own reference)
    e.load_molfile(p.mol);
    e.set_reference_molfile(p.ref ?? p.mol);
    return true;
  });
  if (!ok) {
    // the molecule may have loaded before its reference was refused: show what is there
    scene.touch();
    return false;
  }
  referenceMol = p.ref ?? p.mol;
  scene.select(-1, null);
  scene.touch(false);
  scene.frame(false);
  set({ lab: { ...get().lab, task: p.task, hasReference: true, rmsd: 0, dE: 0 }, panel: "lab" });
  refresh();
  if (p.from && p.ref) notify(`Submission from ${p.from}: overlaid on the reference.`);
  return true;
}

/** Open a lab link (encoded) or a payload received over a live room. */
export async function openLab(encoded: string | LabPayload): Promise<boolean> {
  try {
    return applyLab(typeof encoded === "string" ? await decodeLab(encoded) : encoded);
  } catch (e) {
    notify(message(e), "error");
    return false;
  }
}

/** A molecule arrived over a live room. Hold it until the student chooses to load it. */
export function receiveState(p: LabPayload) {
  set({ lab: { ...get().lab, incoming: p }, panel: "lab" });
}

export function answerIncoming(load: boolean) {
  const p = get().lab.incoming;
  set({ lab: { ...get().lab, incoming: null } });
  if (load && p) applyLab(p);
}

export function receiveSubmission(p: LabPayload) {
  set({ lab: { ...get().lab, submissions: [...get().lab.submissions.slice(-19), p] } });
}
