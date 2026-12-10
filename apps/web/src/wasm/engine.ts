// Typed bridge to the Rust kernel. Everything bulky is read through typed-array views laid
// directly over WASM linear memory: the solver writes, Three.js uploads, nothing is copied
// or serialised in between.

import init, {
  Engine,
  atlas_search,
  elements_json,
  register_element,
  register_ligand,
  smiles_formula,
  type InitOutput,
} from "./pkg/valence_core";

export { Engine, atlas_search, elements_json, register_element, register_ligand, smiles_formula };

let wasm: InitOutput | null = null;
let booting: Promise<InitOutput> | null = null;

export async function loadKernel(): Promise<WebAssembly.Memory> {
  if (!wasm) {
    booting ??= init({ module_or_path: "/wasm/valence_core_bg.wasm" });
    wasm = await booting;
  }
  return wasm.memory;
}

export interface ElementInfo {
  z: number;
  sym: string;
  name: string;
  mass: number;
  en: number;
  rcov: number;
  rvdw: number;
  group: number;
  period: number;
  color: number;
  custom: boolean;
  metal: boolean;
}

export function elementTable(): ElementInfo[] {
  return JSON.parse(elements_json()) as ElementInfo[];
}

/** Zero-copy views over the engine's buffers. Call `refresh()` once per frame. */
export class Views {
  private buffer: ArrayBufferLike | null = null;
  private version = -1;
  atoms = 0;
  sticks = 0;
  positions = new Float32Array(0);
  elements = new Uint16Array(0);
  bonds = new Uint32Array(0);
  stickPos = new Float32Array(0);
  stickMeta = new Uint32Array(0);
  charges = new Float32Array(0);
  occlusion = new Float32Array(0);
  terms = new Float32Array(0);
  dipole = new Float32Array(0);

  constructor(
    private engine: Engine,
    private memory: WebAssembly.Memory,
  ) {}

  /**
   * Re-wrap the views when the topology changed or WASM memory grew (growth detaches every
   * existing view). Returns true when the views were replaced and GPU attributes must be
   * rebound.
   */
  refresh(): boolean {
    const buf = this.memory.buffer;
    const v = this.engine.version();
    if (buf === this.buffer && v === this.version) return false;
    this.buffer = buf;
    this.version = v;
    const e = this.engine;
    const n = (this.atoms = e.atom_count());
    const s = (this.sticks = e.stick_count());
    this.positions = new Float32Array(buf, e.positions_ptr(), n * 3);
    this.elements = new Uint16Array(buf, e.elements_ptr(), n);
    this.bonds = new Uint32Array(buf, e.bonds_ptr(), e.bond_count() * 3);
    this.stickPos = new Float32Array(buf, e.sticks_ptr(), s * 6);
    this.stickMeta = new Uint32Array(buf, e.stick_meta_ptr(), s * 4);
    this.charges = new Float32Array(buf, e.charges_ptr(), n);
    this.occlusion = new Float32Array(buf, e.occlusion_ptr(), n);
    this.terms = new Float32Array(buf, e.terms_ptr(), 8);
    this.dipole = new Float32Array(buf, e.dipole_ptr(), 4);
    return true;
  }

  /** Scalar field grid (RGBA float, dim^3), valid until the next field call or memory growth. */
  grid(): { data: Float32Array; dim: number; box: Float32Array } {
    const dim = this.engine.grid_dim();
    return {
      data: new Float32Array(this.memory.buffer, this.engine.grid_ptr(), dim * dim * dim * 4),
      dim,
      box: this.engine.grid_box(),
    };
  }

  lattice(): { positions: Float32Array; elements: Uint16Array; bonds: Uint32Array } {
    const e = this.engine;
    const buf = this.memory.buffer;
    return {
      positions: new Float32Array(buf, e.lattice_positions_ptr(), e.lattice_count() * 3),
      elements: new Uint16Array(buf, e.lattice_elements_ptr(), e.lattice_count()),
      bonds: new Uint32Array(buf, e.lattice_bonds_ptr(), e.lattice_bond_count() * 2),
    };
  }

  ghost(): Float32Array {
    return new Float32Array(this.memory.buffer, this.engine.ghost_ptr(), this.engine.ghost_count() * 3);
  }
}

export interface Summary {
  flat: boolean;
  atoms: number;
  heavy: number;
  bonds: number;
  formula: string;
  charge: number;
  mw: number;
  components: number;
  settled: boolean;
  energy?: number;
  fmax?: number;
  terms?: number[];
  dipole?: number;
  stereo?: { atom: number; label: string }[];
  ez?: { a: number; b: number; label: string }[];
  rings?: { size: number; atom: number; label: string }[];
  metals?: MetalCentre[];
}

export interface MetalCentre {
  atom: number;
  sym: string;
  cn: number;
  geometry: string;
  oxidation: number;
  d: number;
  spin: string;
  unpaired: number;
  cfse: number;
  moment: number;
  levels: { label: string; e: number; orbitals: number; electrons: number }[];
}

export interface AtomInfo {
  index: number;
  z: number;
  sym: string;
  name: string;
  charge: number;
  isotope: number;
  degree: number;
  implicitH: number;
  mass: number;
  en: number;
  geometry?: string;
  hybridisation?: string;
  lonePairs?: number;
  partial?: number;
}

export interface BondInfo {
  a: number;
  b: number;
  symA: string;
  symB: string;
  order: number;
  length: number;
  ring: boolean;
  rotatable: boolean;
}

export interface AtlasResult {
  molecules: { id: string; name: string; category: string; smiles: string; formula: string; note: string }[];
  reactions: { id: string; name: string; class: string; reactants: string; products: string; note: string }[];
  constants: { name: string; symbol: string; value: string; unit: string }[];
}

export function searchAtlas(q: string): AtlasResult {
  return JSON.parse(atlas_search(q)) as AtlasResult;
}

/** wasm-bindgen errors arrive as Error objects; normalise anything else. */
export function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
