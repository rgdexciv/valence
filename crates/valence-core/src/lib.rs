//! valence-core: the chemistry kernel behind Valence.
//!
//! The WebAssembly surface is the [`Engine`] below. Bulk data never crosses the boundary by
//! value: the `*_ptr` getters return addresses inside WASM linear memory and JavaScript wraps
//! them in typed-array views (positions, bond sticks, charges, scalar fields), so Three.js
//! uploads straight from the solver's own buffers.

pub mod atlas;
pub mod chemistry;
pub mod math;
pub mod mechanics;
pub mod topology;
pub mod workspace;

use wasm_bindgen::prelude::*;
use workspace::Workspace;

fn js<T>(r: Result<T, String>) -> Result<T, JsError> {
    r.map_err(|e| JsError::new(&e))
}

#[wasm_bindgen]
pub struct Engine {
    ws: Workspace,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Engine {
        Engine { ws: Workspace::new() }
    }

    // ---- zero-copy buffers -------------------------------------------------------------
    /// Bumps whenever buffer addresses or lengths may have changed.
    pub fn version(&self) -> u32 {
        self.ws.version
    }
    pub fn atom_count(&self) -> u32 {
        self.ws.mol.n() as u32
    }
    pub fn bond_count(&self) -> u32 {
        (self.ws.bond_buf.len() / 3) as u32
    }
    pub fn stick_count(&self) -> u32 {
        (self.ws.stick_meta.len() / 4) as u32
    }
    /// xyz per atom, f32.
    pub fn positions_ptr(&self) -> *const f32 {
        self.ws.pos_buf.as_ptr()
    }
    /// The same buffer as a typed-array view straight onto WASM memory (no copy). The view is
    /// invalidated when the topology changes or WASM memory grows: re-fetch after `version`
    /// changes.
    pub fn positions_view(&self) -> js_sys::Float32Array {
        unsafe { js_sys::Float32Array::view(&self.ws.pos_buf) }
    }
    /// Zero-copy view of the scalar field (see `grid_ptr`).
    pub fn grid_view(&self) -> js_sys::Float32Array {
        unsafe { js_sys::Float32Array::view(&self.ws.grid.data) }
    }
    /// atomic number per atom, u16.
    pub fn elements_ptr(&self) -> *const u16 {
        self.ws.el_buf.as_ptr()
    }
    /// (atom a, atom b, order) per bond, u32. Order 4 is aromatic.
    pub fn bonds_ptr(&self) -> *const u32 {
        self.ws.bond_buf.as_ptr()
    }
    /// (start xyz, end xyz) per drawn bond line, f32.
    pub fn sticks_ptr(&self) -> *const f32 {
        self.ws.stick_buf.as_ptr()
    }
    /// (atom a, atom b, bond index, flags) per drawn bond line, u32.
    pub fn stick_meta_ptr(&self) -> *const u32 {
        self.ws.stick_meta.as_ptr()
    }
    /// Gasteiger partial charge per atom, f32.
    pub fn charges_ptr(&self) -> *const f32 {
        self.ws.charge_buf.as_ptr()
    }
    /// Ambient-occlusion factor per atom (1 = open, lower = crowded), f32.
    pub fn occlusion_ptr(&self) -> *const f32 {
        self.ws.ao_buf.as_ptr()
    }
    /// [bond, angle, torsion, out-of-plane, van der Waals, restraint, total, max force], f32.
    pub fn terms_ptr(&self) -> *const f32 {
        self.ws.terms_buf.as_ptr()
    }
    /// Dipole moment [x, y, z, magnitude] in debye, f32 (refreshed by `summary`).
    pub fn dipole_ptr(&self) -> *const f32 {
        self.ws.dipole_buf.as_ptr()
    }
    /// Reference geometry aligned onto the current one, xyz per atom, f32.
    pub fn ghost_ptr(&self) -> *const f32 {
        self.ws.ghost_buf.as_ptr()
    }
    pub fn ghost_count(&self) -> u32 {
        (self.ws.ghost_buf.len() / 3) as u32
    }
    /// RGBA scalar field, dim^3 * 4 f32.
    pub fn grid_ptr(&self) -> *const f32 {
        self.ws.grid.data.as_ptr()
    }
    pub fn grid_dim(&self) -> u32 {
        self.ws.grid.dim as u32
    }
    /// [origin x, y, z, edge length] of the field's cube.
    pub fn grid_box(&self) -> Vec<f32> {
        let g = &self.ws.grid;
        vec![g.origin[0] as f32, g.origin[1] as f32, g.origin[2] as f32, g.size as f32]
    }
    pub fn lattice_positions_ptr(&self) -> *const f32 {
        self.ws.lattice.pos.as_ptr()
    }
    pub fn lattice_elements_ptr(&self) -> *const u16 {
        self.ws.lattice.el.as_ptr()
    }
    pub fn lattice_bonds_ptr(&self) -> *const u32 {
        self.ws.lattice.bonds.as_ptr()
    }
    pub fn lattice_count(&self) -> u32 {
        self.ws.lattice.el.len() as u32
    }
    pub fn lattice_bond_count(&self) -> u32 {
        (self.ws.lattice.bonds.len() / 2) as u32
    }
    pub fn lattice_info(&self) -> String {
        self.ws.lattice.info.clone()
    }

    // ---- loading and exchange ----------------------------------------------------------
    pub fn clear(&mut self) {
        self.ws.clear();
    }
    pub fn load_smiles(&mut self, smiles: &str, fold: bool) -> Result<(), JsError> {
        js(self.ws.load_smiles(smiles, fold))
    }
    /// Returns true when the file opened as a 3D model.
    pub fn load_molfile(&mut self, text: &str) -> Result<bool, JsError> {
        js(self.ws.load_molfile(text))
    }
    pub fn smiles(&self) -> String {
        self.ws.smiles()
    }
    pub fn molfile(&self) -> String {
        self.ws.molfile()
    }
    pub fn is_flat(&self) -> bool {
        self.ws.flat
    }
    /// Lossless workspace text, for mirroring onto another device.
    pub fn export_state(&self) -> String {
        self.ws.export_state()
    }
    pub fn import_state(&mut self, text: &str) -> Result<(), JsError> {
        js(self.ws.import_state(text))
    }
    /// Overwrite atom positions (3n floats) keeping the topology.
    pub fn set_positions(&mut self, xyz: &[f32]) -> Result<(), JsError> {
        js(self.ws.set_positions(xyz))
    }

    // ---- live mechanics ----------------------------------------------------------------
    /// Advance the force-field relaxation by up to `n` gradient steps; returns the energy.
    pub fn step(&mut self, n: u32) -> f64 {
        self.ws.step(n)
    }
    pub fn settle(&mut self, max_steps: u32) -> f64 {
        self.ws.settle(max_steps)
    }
    pub fn wake(&mut self) {
        self.ws.wake();
    }
    pub fn settled(&self) -> bool {
        self.ws.solver.settled
    }
    pub fn energy(&self) -> f64 {
        self.ws.solver.energy
    }

    // ---- 2D <-> 3D ---------------------------------------------------------------------
    pub fn fold(&mut self) {
        self.ws.fold();
    }
    pub fn unfold_begin(&mut self) -> bool {
        self.ws.unfold_begin()
    }
    pub fn unfold_morph(&mut self, t: f64) {
        self.ws.unfold_morph(t);
    }
    pub fn unfold_end(&mut self) {
        self.ws.unfold_end();
    }

    // ---- sketching ---------------------------------------------------------------------
    pub fn sketch_add_atom(&mut self, el: u16, x: f64, y: f64) -> Result<u32, JsError> {
        js(self.ws.sketch_add_atom(el, x, y)).map(|i| i as u32)
    }
    pub fn sketch_bond(&mut self, a: u32, b: u32, order: u8) -> Result<(), JsError> {
        js(self.ws.sketch_bond(a as usize, b as usize, order))
    }
    pub fn sketch_ring(&mut self, n: u32, aromatic: bool, x: f64, y: f64, atom: i32, bond_a: i32, bond_b: i32) -> Result<(), JsError> {
        js(self.ws.sketch_ring(n as usize, aromatic, x, y, atom, bond_a, bond_b))
    }
    pub fn set_element(&mut self, i: u32, el: u16) -> Result<(), JsError> {
        js(self.ws.set_element(i as usize, el))
    }

    // ---- building ----------------------------------------------------------------------
    pub fn spawn(&mut self, el: u16, x: f64, y: f64, z: f64) -> Result<u32, JsError> {
        js(self.ws.spawn(el, x, y, z)).map(|i| i as u32)
    }
    pub fn attach(&mut self, target: u32, fragment: &str) -> Result<u32, JsError> {
        js(self.ws.attach(target as usize, fragment)).map(|i| i as u32)
    }
    pub fn delete_atom(&mut self, i: u32) -> Result<(), JsError> {
        js(self.ws.delete_atom(i as usize))
    }
    pub fn set_bond_order(&mut self, a: u32, b: u32, order: u8) -> Result<(), JsError> {
        js(self.ws.set_bond_order(a as usize, b as usize, order))
    }
    pub fn set_charge(&mut self, i: u32, q: i32) {
        self.ws.set_charge(i as usize, q);
    }
    pub fn set_isotope(&mut self, i: u32, mass_number: u32) {
        self.ws.set_isotope(i as usize, mass_number);
    }

    // ---- direct manipulation -----------------------------------------------------------
    pub fn drag_begin(&mut self, i: u32) {
        self.ws.drag_begin(i as usize);
    }
    pub fn drag_to(&mut self, i: u32, x: f64, y: f64, z: f64) {
        self.ws.drag_to(i as usize, x, y, z);
    }
    pub fn drag_end(&mut self, i: u32) {
        self.ws.drag_end(i as usize);
    }
    pub fn twist_begin(&mut self, a: u32, b: u32) -> Result<f64, JsError> {
        js(self.ws.twist_begin(a as usize, b as usize))
    }
    pub fn twist_set(&mut self, delta_rad: f64) {
        self.ws.twist_set(delta_rad);
    }
    pub fn twist_end(&mut self) {
        self.ws.twist_end();
    }
    pub fn twist_angle(&self) -> f64 {
        self.ws.twist_angle()
    }
    pub fn torsion_profile(&mut self, a: u32, b: u32) -> Vec<f32> {
        self.ws.torsion_profile(a as usize, b as usize)
    }
    pub fn ring_flip(&mut self, atom: u32) -> Result<(), JsError> {
        js(self.ws.ring_flip(atom as usize))
    }
    pub fn curly_arrow(&mut self, from: u32, to: u32) -> Result<String, JsError> {
        js(self.ws.curly_arrow(from as usize, to as usize))
    }

    // ---- analysis ----------------------------------------------------------------------
    pub fn summary(&mut self) -> String {
        self.ws.summary_json()
    }
    pub fn point_group(&self) -> String {
        self.ws.point_group()
    }
    pub fn atom_info(&self, i: u32) -> String {
        self.ws.atom_json(i as usize)
    }
    pub fn bond_info(&self, a: u32, b: u32) -> String {
        self.ws.bond_json(a as usize, b as usize)
    }
    pub fn measure_angle(&self, a: u32, b: u32, c: u32) -> f64 {
        let n = self.ws.mol.n() as u32;
        if a >= n || b >= n || c >= n {
            return f64::NAN;
        }
        self.ws.measure_angle(a as usize, b as usize, c as usize)
    }
    pub fn measure_dihedral(&self, a: u32, b: u32, c: u32, d: u32) -> f64 {
        let n = self.ws.mol.n() as u32;
        if a >= n || b >= n || c >= n || d >= n {
            return f64::NAN;
        }
        self.ws.measure_dihedral(a as usize, b as usize, c as usize, d as usize)
    }
    /// Neighbour indices of an atom.
    pub fn neighbors(&self, i: u32) -> Vec<u32> {
        if (i as usize) >= self.ws.mol.n() {
            return vec![];
        }
        self.ws.mol.nbrs(i as usize).into_iter().map(|x| x as u32).collect()
    }

    // ---- scalar fields -----------------------------------------------------------------
    pub fn field_density(&mut self, dim: u32) {
        self.ws.field_density(dim as usize);
    }
    pub fn field_atomic(&mut self, atom: u32, n: u32, l: u32, m: i32, dim: u32) -> Result<String, JsError> {
        js(self.ws.field_atomic(atom as usize, n, l, m, dim as usize))
    }
    pub fn field_mo(&mut self, offset: i32, dim: u32) -> Result<String, JsError> {
        js(self.ws.field_mo(offset, dim as usize))
    }

    // ---- materials ---------------------------------------------------------------------
    #[allow(clippy::too_many_arguments)]
    pub fn lattice_build(&mut self, kind: &str, el_a: u16, el_b: u16, a: f64, nx: u32, ny: u32, nz: u32) -> Result<(), JsError> {
        js(self.ws.lattice_build(kind, el_a, el_b, a, nx, ny, nz))
    }

    // ---- lab overlay -------------------------------------------------------------------
    pub fn set_reference(&mut self) {
        self.ws.set_reference();
    }
    pub fn clear_reference(&mut self) {
        self.ws.clear_reference();
    }
    /// Use a MOL file of the same molecule as the comparison reference.
    pub fn set_reference_molfile(&mut self, text: &str) -> Result<(), JsError> {
        js(self.ws.set_reference_molfile(text))
    }
    /// [RMSD in angstrom, energy difference in kcal/mol]; RMSD -1 when not comparable.
    pub fn compare_reference(&mut self) -> Vec<f64> {
        let (r, e) = self.ws.compare_reference();
        vec![r, e]
    }
}

// ---- stateless helpers -------------------------------------------------------------------

/// Element table as JSON (built-in elements plus registered custom ones).
#[wasm_bindgen]
pub fn elements_json() -> String {
    atlas::elements::table_json()
}

/// Search the Chemical Atlas; returns JSON {molecules, reactions, constants}.
#[wasm_bindgen]
pub fn atlas_search(query: &str) -> String {
    atlas::catalog::search_json(query)
}

/// Register a hypothetical element and return its element id.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn register_element(symbol: &str, name: &str, mass: f64, en: f64, valence: u8, lone_pairs: u8, rcov: f64, rvdw: f64, color: u32, metal: bool) -> Result<u16, JsError> {
    js(topology::custom::register(symbol, name, mass, en, valence, lone_pairs, rcov, rvdw, color, metal))
}

/// Save a named ligand (attachment SMILES with one `*`).
#[wasm_bindgen]
pub fn register_ligand(name: &str, smiles: &str) -> Result<(), JsError> {
    js(topology::custom::register_ligand(name, smiles))
}

/// Check a SMILES string without loading it; returns its molecular formula.
#[wasm_bindgen]
pub fn smiles_formula(smiles: &str) -> Result<String, JsError> {
    js(topology::smiles::parse_smiles(smiles).map(|m| m.formula()))
}
