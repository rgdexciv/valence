/* tslint:disable */
/* eslint-disable */

export class Engine {
    free(): void;
    [Symbol.dispose](): void;
    atom_count(): number;
    atom_info(i: number): string;
    attach(target: number, fragment: string): number;
    bond_count(): number;
    bond_info(a: number, b: number): string;
    /**
     * (atom a, atom b, order) per bond, u32. Order 4 is aromatic.
     */
    bonds_ptr(): number;
    /**
     * Gasteiger partial charge per atom, f32.
     */
    charges_ptr(): number;
    clear(): void;
    clear_reference(): void;
    /**
     * [RMSD in angstrom, energy difference in kcal/mol]; RMSD -1 when not comparable.
     */
    compare_reference(): Float64Array;
    curly_arrow(from: number, to: number): string;
    delete_atom(i: number): void;
    /**
     * Dipole moment [x, y, z, magnitude] in debye, f32 (refreshed by `summary`).
     */
    dipole_ptr(): number;
    drag_begin(i: number): void;
    drag_end(i: number): void;
    drag_to(i: number, x: number, y: number, z: number): void;
    /**
     * atomic number per atom, u16.
     */
    elements_ptr(): number;
    energy(): number;
    /**
     * Lossless workspace text, for mirroring onto another device.
     */
    export_state(): string;
    field_atomic(atom: number, n: number, l: number, m: number, dim: number): string;
    field_density(dim: number): void;
    field_mo(offset: number, dim: number): string;
    fold(): void;
    ghost_count(): number;
    /**
     * Reference geometry aligned onto the current one, xyz per atom, f32.
     */
    ghost_ptr(): number;
    /**
     * [origin x, y, z, edge length] of the field's cube.
     */
    grid_box(): Float32Array;
    grid_dim(): number;
    /**
     * RGBA scalar field, dim^3 * 4 f32.
     */
    grid_ptr(): number;
    /**
     * Zero-copy view of the scalar field (see `grid_ptr`).
     */
    grid_view(): Float32Array;
    import_state(text: string): void;
    is_flat(): boolean;
    lattice_bond_count(): number;
    lattice_bonds_ptr(): number;
    lattice_build(kind: string, el_a: number, el_b: number, a: number, nx: number, ny: number, nz: number): void;
    lattice_count(): number;
    lattice_elements_ptr(): number;
    lattice_info(): string;
    lattice_positions_ptr(): number;
    /**
     * Returns true when the file opened as a 3D model.
     */
    load_molfile(text: string): boolean;
    load_smiles(smiles: string, fold: boolean): void;
    measure_angle(a: number, b: number, c: number): number;
    measure_dihedral(a: number, b: number, c: number, d: number): number;
    molfile(): string;
    /**
     * Neighbour indices of an atom.
     */
    neighbors(i: number): Uint32Array;
    constructor();
    /**
     * Ambient-occlusion factor per atom (1 = open, lower = crowded), f32.
     */
    occlusion_ptr(): number;
    point_group(): string;
    /**
     * xyz per atom, f32.
     */
    positions_ptr(): number;
    /**
     * The same buffer as a typed-array view straight onto WASM memory (no copy). The view is
     * invalidated when the topology changes or WASM memory grows: re-fetch after `version`
     * changes.
     */
    positions_view(): Float32Array;
    ring_flip(atom: number): void;
    set_bond_order(a: number, b: number, order: number): void;
    set_charge(i: number, q: number): void;
    set_element(i: number, el: number): void;
    set_isotope(i: number, mass_number: number): void;
    /**
     * Overwrite atom positions (3n floats) keeping the topology.
     */
    set_positions(xyz: Float32Array | number[]): void;
    set_reference(): void;
    /**
     * Use a MOL file of the same molecule as the comparison reference.
     */
    set_reference_molfile(text: string): void;
    settle(max_steps: number): number;
    settled(): boolean;
    sketch_add_atom(el: number, x: number, y: number): number;
    sketch_bond(a: number, b: number, order: number): void;
    sketch_ring(n: number, aromatic: boolean, x: number, y: number, atom: number, bond_a: number, bond_b: number): void;
    smiles(): string;
    spawn(el: number, x: number, y: number, z: number): number;
    /**
     * Advance the force-field relaxation by up to `n` gradient steps; returns the energy.
     */
    step(n: number): number;
    stick_count(): number;
    /**
     * (atom a, atom b, bond index, flags) per drawn bond line, u32.
     */
    stick_meta_ptr(): number;
    /**
     * (start xyz, end xyz) per drawn bond line, f32.
     */
    sticks_ptr(): number;
    summary(): string;
    /**
     * [bond, angle, torsion, out-of-plane, van der Waals, restraint, total, max force], f32.
     */
    terms_ptr(): number;
    torsion_profile(a: number, b: number): Float32Array;
    twist_angle(): number;
    twist_begin(a: number, b: number): number;
    twist_end(): void;
    twist_set(delta_rad: number): void;
    unfold_begin(): boolean;
    unfold_end(): void;
    unfold_morph(t: number): void;
    /**
     * Bumps whenever buffer addresses or lengths may have changed.
     */
    version(): number;
    wake(): void;
}

/**
 * Search the Chemical Atlas; returns JSON {molecules, reactions, constants}.
 */
export function atlas_search(query: string): string;

/**
 * Element table as JSON (built-in elements plus registered custom ones).
 */
export function elements_json(): string;

/**
 * Register a hypothetical element and return its element id.
 */
export function register_element(symbol: string, name: string, mass: number, en: number, valence: number, lone_pairs: number, rcov: number, rvdw: number, color: number, metal: boolean): number;

/**
 * Save a named ligand (attachment SMILES with one `*`).
 */
export function register_ligand(name: string, smiles: string): void;

/**
 * Check a SMILES string without loading it; returns its molecular formula.
 */
export function smiles_formula(smiles: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_engine_free: (a: number, b: number) => void;
    readonly atlas_search: (a: number, b: number) => [number, number];
    readonly elements_json: () => [number, number];
    readonly engine_atom_count: (a: number) => number;
    readonly engine_atom_info: (a: number, b: number) => [number, number];
    readonly engine_attach: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly engine_bond_count: (a: number) => number;
    readonly engine_bond_info: (a: number, b: number, c: number) => [number, number];
    readonly engine_bonds_ptr: (a: number) => number;
    readonly engine_charges_ptr: (a: number) => number;
    readonly engine_clear: (a: number) => void;
    readonly engine_clear_reference: (a: number) => void;
    readonly engine_compare_reference: (a: number) => [number, number];
    readonly engine_curly_arrow: (a: number, b: number, c: number) => [number, number, number, number];
    readonly engine_delete_atom: (a: number, b: number) => [number, number];
    readonly engine_dipole_ptr: (a: number) => number;
    readonly engine_drag_begin: (a: number, b: number) => void;
    readonly engine_drag_end: (a: number, b: number) => void;
    readonly engine_drag_to: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly engine_elements_ptr: (a: number) => number;
    readonly engine_energy: (a: number) => number;
    readonly engine_export_state: (a: number) => [number, number];
    readonly engine_field_atomic: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly engine_field_density: (a: number, b: number) => void;
    readonly engine_field_mo: (a: number, b: number, c: number) => [number, number, number, number];
    readonly engine_fold: (a: number) => void;
    readonly engine_ghost_count: (a: number) => number;
    readonly engine_ghost_ptr: (a: number) => number;
    readonly engine_grid_box: (a: number) => [number, number];
    readonly engine_grid_dim: (a: number) => number;
    readonly engine_grid_ptr: (a: number) => number;
    readonly engine_grid_view: (a: number) => any;
    readonly engine_import_state: (a: number, b: number, c: number) => [number, number];
    readonly engine_is_flat: (a: number) => number;
    readonly engine_lattice_bond_count: (a: number) => number;
    readonly engine_lattice_bonds_ptr: (a: number) => number;
    readonly engine_lattice_build: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number];
    readonly engine_lattice_count: (a: number) => number;
    readonly engine_lattice_elements_ptr: (a: number) => number;
    readonly engine_lattice_info: (a: number) => [number, number];
    readonly engine_lattice_positions_ptr: (a: number) => number;
    readonly engine_load_molfile: (a: number, b: number, c: number) => [number, number, number];
    readonly engine_load_smiles: (a: number, b: number, c: number, d: number) => [number, number];
    readonly engine_measure_angle: (a: number, b: number, c: number, d: number) => number;
    readonly engine_measure_dihedral: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly engine_molfile: (a: number) => [number, number];
    readonly engine_neighbors: (a: number, b: number) => [number, number];
    readonly engine_new: () => number;
    readonly engine_occlusion_ptr: (a: number) => number;
    readonly engine_point_group: (a: number) => [number, number];
    readonly engine_positions_ptr: (a: number) => number;
    readonly engine_positions_view: (a: number) => any;
    readonly engine_ring_flip: (a: number, b: number) => [number, number];
    readonly engine_set_bond_order: (a: number, b: number, c: number, d: number) => [number, number];
    readonly engine_set_charge: (a: number, b: number, c: number) => void;
    readonly engine_set_element: (a: number, b: number, c: number) => [number, number];
    readonly engine_set_isotope: (a: number, b: number, c: number) => void;
    readonly engine_set_positions: (a: number, b: number, c: number) => [number, number];
    readonly engine_set_reference: (a: number) => void;
    readonly engine_set_reference_molfile: (a: number, b: number, c: number) => [number, number];
    readonly engine_settle: (a: number, b: number) => number;
    readonly engine_settled: (a: number) => number;
    readonly engine_sketch_add_atom: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly engine_sketch_bond: (a: number, b: number, c: number, d: number) => [number, number];
    readonly engine_sketch_ring: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly engine_smiles: (a: number) => [number, number];
    readonly engine_spawn: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly engine_step: (a: number, b: number) => number;
    readonly engine_stick_count: (a: number) => number;
    readonly engine_stick_meta_ptr: (a: number) => number;
    readonly engine_sticks_ptr: (a: number) => number;
    readonly engine_summary: (a: number) => [number, number];
    readonly engine_terms_ptr: (a: number) => number;
    readonly engine_torsion_profile: (a: number, b: number, c: number) => [number, number];
    readonly engine_twist_angle: (a: number) => number;
    readonly engine_twist_begin: (a: number, b: number, c: number) => [number, number, number];
    readonly engine_twist_end: (a: number) => void;
    readonly engine_twist_set: (a: number, b: number) => void;
    readonly engine_unfold_begin: (a: number) => number;
    readonly engine_unfold_end: (a: number) => void;
    readonly engine_unfold_morph: (a: number, b: number) => void;
    readonly engine_version: (a: number) => number;
    readonly engine_wake: (a: number) => void;
    readonly register_element: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number, number];
    readonly register_ligand: (a: number, b: number, c: number, d: number) => [number, number];
    readonly smiles_formula: (a: number, b: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
