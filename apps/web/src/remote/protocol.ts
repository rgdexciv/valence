// What travels between the controller (the phone) and the stage (the big screen), and the
// checks the stage runs on it. Only a device holding the pairing key can send at all, but a
// key holder is still not trusted with anything beyond driving the molecule.

import type { ViewMode } from "@/canvas/scene";

export const VIEWS: readonly ViewMode[] = ["sticks", "fill", "cloud", "surface", "orbital"];

/** How the stage's camera behaves. */
export type CameraMode = "follow" | "auto" | "turntable";
export type LabelMode = "off" | "hetero" | "heavy" | "all";

/** Everything about the big screen that the presenter can change from the phone. */
export interface StageSettings {
  camera: CameraMode;
  /** Turntable speed, OrbitControls units (2 = one turn in 30 s at 60 fps). */
  spin: number;
  /** Name and formula, top left. */
  title: boolean;
  /** Energy, point group, dipole and the current orbital, bottom left. */
  readout: boolean;
  /** The selected atom or bond, described, bottom right. */
  details: boolean;
  /** Element symbols on the 3D model. */
  labels: LabelMode;
  /** R/S and E/Z chips. */
  stereo: boolean;
  /** A pulsing ring on whatever the presenter selects. */
  spotlight: boolean;
  /** Mechanism and ring-flip descriptions as they happen. */
  narrate: boolean;
  scale: boolean;
  caption: string;
  captionOn: boolean;
  /** Overlay text size, 0 (room) to 3 (hall). */
  size: number;
  /** Fade the stage to black. */
  blank: boolean;
  /** Stage background: plain paper, calibrated grid or a dark projection surface. */
  ground: "white" | "grid" | "black" | "graphite";
}

export const DEFAULT_STAGE: StageSettings = {
  camera: "follow",
  spin: 1.2,
  title: true,
  readout: true,
  details: true,
  labels: "off",
  stereo: true,
  spotlight: true,
  narrate: true,
  scale: false,
  caption: "",
  captionOn: false,
  size: 1,
  blank: false,
  ground: "white",
};

/** Camera pose relative to the framed view, so a portrait phone can steer a landscape stage. */
export interface CamPose {
  /** Polar angle from +z, radians. */
  p: number;
  /** Azimuth, radians. */
  a: number;
  /** Distance as a multiple of the distance that frames the molecule. */
  k: number;
  /** Pan away from the framed target, angstroms. */
  t: [number, number, number];
}

export interface CustomDef {
  z: number;
  symbol: string;
  name: string;
  mass: number;
  en: number;
  valence: number;
  lonePairs: number;
  rcov: number;
  rvdw: number;
  color: number;
  metal: boolean;
}

export interface Snapshot {
  nonce: string;
  state: string;
  custom: CustomDef[];
  title: { name: string; formula: string; stereo?: string } | null;
  view: ViewMode;
  dipole: boolean;
  lattice: { on: boolean; kind: string; elA: number; elB: number; a: number; n: number };
  orbital: { kind: "atomic" | "mo"; n: number; l: number; m: number; offset: number; atom: number | null } | null;
  selection: { atom: number | null; bond: [number, number] | null };
  reference: string | null;
  stage: StageSettings;
  cam: CamPose | null;
}

// ---- engine operations -------------------------------------------------------------------
//
// The controller's engine is wrapped so every editing call is repeated on the stage's engine.
// Both engines are deterministic, so the same calls on the same state give the same molecule.
// Each argument is typed here; anything else is refused before it reaches the kernel.

type Arg = "u" | "i" | "f" | "b" | "s";
const S_SMALL = 4_000;
const S_FILE = 2_000_000;

export const OPS: Record<string, { args: Arg[]; max?: number }> = {
  clear: { args: [] },
  load_smiles: { args: ["s", "b"], max: S_SMALL },
  load_molfile: { args: ["s"], max: S_FILE },
  import_state: { args: ["s"], max: S_FILE },
  sketch_add_atom: { args: ["u", "f", "f"] },
  sketch_bond: { args: ["u", "u", "u"] },
  sketch_ring: { args: ["u", "b", "f", "f", "i", "i", "i"] },
  set_element: { args: ["u", "u"] },
  spawn: { args: ["u", "f", "f", "f"] },
  attach: { args: ["u", "s"], max: S_SMALL },
  delete_atom: { args: ["u"] },
  set_bond_order: { args: ["u", "u", "u"] },
  set_charge: { args: ["u", "i"] },
  set_isotope: { args: ["u", "u"] },
  drag_begin: { args: ["u"] },
  drag_to: { args: ["u", "f", "f", "f"] },
  drag_end: { args: ["u"] },
  twist_begin: { args: ["u", "u"] },
  twist_set: { args: ["f"] },
  twist_end: { args: [] },
  ring_flip: { args: ["u"] },
  curly_arrow: { args: ["u", "u"] },
  fold: { args: [] },
  unfold_begin: { args: [] },
  set_reference: { args: [] },
  clear_reference: { args: [] },
  set_reference_molfile: { args: ["s"], max: S_FILE },
  wake: { args: [] },
};

/** Argument positions that hold an element number (custom elements may be numbered differently). */
export const ELEMENT_ARG: Record<string, number> = { sketch_add_atom: 0, set_element: 1, spawn: 0 };

export function validOp(m: unknown, a: unknown): a is unknown[] {
  if (typeof m !== "string" || !Object.hasOwn(OPS, m) || !Array.isArray(a)) return false;
  const spec = OPS[m];
  if (a.length !== spec.args.length) return false;
  return spec.args.every((k, i) => {
    const v = a[i];
    switch (k) {
      case "u":
        return Number.isInteger(v) && (v as number) >= 0 && (v as number) < 2 ** 31;
      case "i":
        return Number.isInteger(v) && Math.abs(v as number) < 2 ** 31;
      case "f":
        return typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e5;
      case "b":
        return typeof v === "boolean";
      case "s":
        return typeof v === "string" && v.length <= (spec.max ?? S_SMALL);
    }
  });
}

// ---- small validators ------------------------------------------------------------------

export const isNum = (v: unknown, lo = -1e6, hi = 1e6): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
export const isInt = (v: unknown, lo = -1e6, hi = 1e6): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
export const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parsePose(v: unknown): CamPose | null {
  if (!isObj(v)) return null;
  const t = v.t;
  if (!isNum(v.p, 0, Math.PI) || !isNum(v.a, -100, 100) || !isNum(v.k, 0.05, 50) || !Array.isArray(t) || t.length !== 3 || !t.every((x) => isNum(x, -1000, 1000))) return null;
  return { p: v.p, a: v.a, k: v.k, t: [t[0], t[1], t[2]] };
}

export function parseSelection(v: unknown): Snapshot["selection"] | null {
  if (!isObj(v)) return null;
  const atom = v.atom === null ? null : isInt(v.atom, 0, 1e5) ? v.atom : undefined;
  const b = v.bond;
  const bond = b === null ? null : Array.isArray(b) && b.length === 2 && b.every((x) => isInt(x, 0, 1e5)) ? ([b[0], b[1]] as [number, number]) : undefined;
  if (atom === undefined || bond === undefined) return null;
  return { atom, bond };
}

export function parseTitle(v: unknown): Snapshot["title"] | undefined {
  if (v === null) return null;
  if (!isObj(v) || !isStr(v.name, 200) || !isStr(v.formula, 200)) return undefined;
  const t: NonNullable<Snapshot["title"]> = { name: v.name, formula: v.formula };
  if (v.stereo !== undefined) {
    if (!isStr(v.stereo, 200)) return undefined;
    t.stereo = v.stereo;
  }
  return t;
}

/** Keep only known settings with sane values. */
export function parseStagePatch(v: unknown): Partial<StageSettings> {
  const out: Partial<StageSettings> = {};
  if (!isObj(v)) return out;
  if (v.camera === "follow" || v.camera === "auto" || v.camera === "turntable") out.camera = v.camera;
  if (isNum(v.spin, 0.1, 8)) out.spin = v.spin;
  for (const k of ["title", "readout", "details", "stereo", "spotlight", "narrate", "scale", "captionOn", "blank"] as const) {
    if (typeof v[k] === "boolean") out[k] = v[k] as boolean;
  }
  if (v.labels === "off" || v.labels === "hetero" || v.labels === "heavy" || v.labels === "all") out.labels = v.labels;
  if (isStr(v.caption, 280)) out.caption = v.caption;
  if (isInt(v.size, 0, 3)) out.size = v.size;
  if (v.ground === "white" || v.ground === "grid" || v.ground === "black" || v.ground === "graphite") out.ground = v.ground;
  return out;
}

export function parseCustom(v: unknown): CustomDef | null {
  if (!isObj(v)) return null;
  if (!isInt(v.z, 0, 65535) || !isStr(v.symbol, 3) || !isStr(v.name, 40)) return null;
  if (!isNum(v.mass, 0, 1e4) || !isNum(v.en, 0, 10) || !isInt(v.valence, 0, 8) || !isInt(v.lonePairs, 0, 4)) return null;
  if (!isNum(v.rcov, 0.1, 5) || !isNum(v.rvdw, 0.1, 6) || !isInt(v.color, 0, 0xffffff) || typeof v.metal !== "boolean") return null;
  return { z: v.z, symbol: v.symbol, name: v.name, mass: v.mass, en: v.en, valence: v.valence, lonePairs: v.lonePairs, rcov: v.rcov, rvdw: v.rvdw, color: v.color, metal: v.metal };
}

export function parseSnapshot(v: unknown): Snapshot | null {
  if (!isObj(v)) return null;
  if (!isStr(v.nonce, 64) || !isStr(v.state, S_FILE) || !Array.isArray(v.custom) || v.custom.length > 64) return null;
  const custom: CustomDef[] = [];
  for (const c of v.custom) {
    const d = parseCustom(c);
    if (!d) return null;
    custom.push(d);
  }
  const title = parseTitle(v.title);
  if (title === undefined) return null;
  if (!VIEWS.includes(v.view as ViewMode) || typeof v.dipole !== "boolean") return null;
  const l = v.lattice;
  if (!isObj(l) || typeof l.on !== "boolean" || !isStr(l.kind, 16) || !isInt(l.elA, 0, 65535) || !isInt(l.elB, 0, 65535) || !isNum(l.a, 0.5, 20) || !isInt(l.n, 1, 8)) return null;
  let orbital: Snapshot["orbital"] = null;
  if (v.orbital !== null) {
    const o = v.orbital;
    if (!isObj(o) || (o.kind !== "atomic" && o.kind !== "mo") || !isInt(o.n, 1, 7) || !isInt(o.l, 0, 6) || !isInt(o.m, -6, 6) || !isInt(o.offset, -200, 200)) return null;
    const atom = o.atom === null ? null : isInt(o.atom, 0, 1e5) ? o.atom : undefined;
    if (atom === undefined) return null;
    orbital = { kind: o.kind, n: o.n, l: o.l, m: o.m, offset: o.offset, atom };
  }
  const selection = parseSelection(v.selection);
  if (!selection) return null;
  if (v.reference !== null && !isStr(v.reference, S_FILE)) return null;
  const cam = v.cam === null ? null : parsePose(v.cam);
  if (v.cam !== null && !cam) return null;
  return {
    nonce: v.nonce,
    state: v.state,
    custom,
    title,
    view: v.view as ViewMode,
    dipole: v.dipole,
    lattice: { on: l.on, kind: l.kind, elA: l.elA, elB: l.elB, a: l.a, n: l.n },
    orbital,
    selection,
    reference: (v.reference as string | null) ?? null,
    stage: { ...DEFAULT_STAGE, ...parseStagePatch(v.stage) },
    cam,
  };
}
