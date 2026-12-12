/* @ts-self-types="./valence_core.d.ts" */

export class Engine {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        EngineFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_engine_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    atom_count() {
        const ret = wasm.engine_atom_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} i
     * @returns {string}
     */
    atom_info(i) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_atom_info(this.__wbg_ptr, i);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} target
     * @param {string} fragment
     * @returns {number}
     */
    attach(target, fragment) {
        const val2 = +target;
        const ptr0 = passStringToWasm0(fragment, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_attach(this.__wbg_ptr, val2, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @returns {number}
     */
    bond_count() {
        const ret = wasm.engine_bond_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} a
     * @param {number} b
     * @returns {string}
     */
    bond_info(a, b) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_bond_info(this.__wbg_ptr, a, b);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * (atom a, atom b, order) per bond, u32. Order 4 is aromatic.
     * @returns {number}
     */
    bonds_ptr() {
        const ret = wasm.engine_bonds_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Gasteiger partial charge per atom, f32.
     * @returns {number}
     */
    charges_ptr() {
        const ret = wasm.engine_charges_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    clear() {
        wasm.engine_clear(this.__wbg_ptr);
    }
    clear_reference() {
        wasm.engine_clear_reference(this.__wbg_ptr);
    }
    /**
     * [RMSD in angstrom, energy difference in kcal/mol]; RMSD -1 when not comparable.
     * @returns {Float64Array}
     */
    compare_reference() {
        const ret = wasm.engine_compare_reference(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * @param {number} from
     * @param {number} to
     * @returns {string}
     */
    curly_arrow(from, to) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.engine_curly_arrow(this.__wbg_ptr, from, to);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * @param {number} i
     */
    delete_atom(i) {
        const ret = wasm.engine_delete_atom(this.__wbg_ptr, i);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Dipole moment [x, y, z, magnitude] in debye, f32 (refreshed by `summary`).
     * @returns {number}
     */
    dipole_ptr() {
        const ret = wasm.engine_dipole_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} i
     */
    drag_begin(i) {
        wasm.engine_drag_begin(this.__wbg_ptr, i);
    }
    /**
     * @param {number} i
     */
    drag_end(i) {
        wasm.engine_drag_end(this.__wbg_ptr, i);
    }
    /**
     * @param {number} i
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    drag_to(i, x, y, z) {
        wasm.engine_drag_to(this.__wbg_ptr, i, x, y, z);
    }
    /**
     * atomic number per atom, u16.
     * @returns {number}
     */
    elements_ptr() {
        const ret = wasm.engine_elements_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    energy() {
        const ret = wasm.engine_energy(this.__wbg_ptr);
        return ret;
    }
    /**
     * Lossless workspace text, for mirroring onto another device.
     * @returns {string}
     */
    export_state() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_export_state(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} atom
     * @param {number} n
     * @param {number} l
     * @param {number} m
     * @param {number} dim
     * @returns {string}
     */
    field_atomic(atom, n, l, m, dim) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.engine_field_atomic(this.__wbg_ptr, atom, n, l, m, dim);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * @param {number} dim
     */
    field_density(dim) {
        wasm.engine_field_density(this.__wbg_ptr, dim);
    }
    /**
     * @param {number} offset
     * @param {number} dim
     * @returns {string}
     */
    field_mo(offset, dim) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.engine_field_mo(this.__wbg_ptr, offset, dim);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    fold() {
        wasm.engine_fold(this.__wbg_ptr);
    }
    /**
     * @returns {number}
     */
    ghost_count() {
        const ret = wasm.engine_ghost_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Reference geometry aligned onto the current one, xyz per atom, f32.
     * @returns {number}
     */
    ghost_ptr() {
        const ret = wasm.engine_ghost_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * [origin x, y, z, edge length] of the field's cube.
     * @returns {Float32Array}
     */
    grid_box() {
        const ret = wasm.engine_grid_box(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {number}
     */
    grid_dim() {
        const ret = wasm.engine_grid_dim(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * RGBA scalar field, dim^3 * 4 f32.
     * @returns {number}
     */
    grid_ptr() {
        const ret = wasm.engine_grid_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Zero-copy view of the scalar field (see `grid_ptr`).
     * @returns {Float32Array}
     */
    grid_view() {
        const ret = wasm.engine_grid_view(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {string} text
     */
    import_state(text) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_import_state(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @returns {boolean}
     */
    is_flat() {
        const ret = wasm.engine_is_flat(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    lattice_bond_count() {
        const ret = wasm.engine_lattice_bond_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    lattice_bonds_ptr() {
        const ret = wasm.engine_lattice_bonds_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {string} kind
     * @param {number} el_a
     * @param {number} el_b
     * @param {number} a
     * @param {number} nx
     * @param {number} ny
     * @param {number} nz
     */
    lattice_build(kind, el_a, el_b, a, nx, ny, nz) {
        const val2 = +el_a;
        const val3 = +el_b;
        const val4 = +a;
        const val5 = +nx;
        const val6 = +ny;
        const val7 = +nz;
        const ptr0 = passStringToWasm0(kind, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_lattice_build(this.__wbg_ptr, ptr0, len0, val2, val3, val4, val5, val6, val7);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @returns {number}
     */
    lattice_count() {
        const ret = wasm.engine_lattice_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    lattice_elements_ptr() {
        const ret = wasm.engine_lattice_elements_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {string}
     */
    lattice_info() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_lattice_info(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    lattice_positions_ptr() {
        const ret = wasm.engine_lattice_positions_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns true when the file opened as a 3D model.
     * @param {string} text
     * @returns {boolean}
     */
    load_molfile(text) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_load_molfile(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * @param {string} smiles
     * @param {boolean} fold
     */
    load_smiles(smiles, fold) {
        const val2 = +fold;
        const ptr0 = passStringToWasm0(smiles, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_load_smiles(this.__wbg_ptr, ptr0, len0, val2);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} a
     * @param {number} b
     * @param {number} c
     * @returns {number}
     */
    measure_angle(a, b, c) {
        const ret = wasm.engine_measure_angle(this.__wbg_ptr, a, b, c);
        return ret;
    }
    /**
     * @param {number} a
     * @param {number} b
     * @param {number} c
     * @param {number} d
     * @returns {number}
     */
    measure_dihedral(a, b, c, d) {
        const ret = wasm.engine_measure_dihedral(this.__wbg_ptr, a, b, c, d);
        return ret;
    }
    /**
     * @returns {string}
     */
    molfile() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_molfile(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Neighbour indices of an atom.
     * @param {number} i
     * @returns {Uint32Array}
     */
    neighbors(i) {
        const ret = wasm.engine_neighbors(this.__wbg_ptr, i);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    constructor() {
        const ret = wasm.engine_new();
        this.__wbg_ptr = ret;
        EngineFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Ambient-occlusion factor per atom (1 = open, lower = crowded), f32.
     * @returns {number}
     */
    occlusion_ptr() {
        const ret = wasm.engine_occlusion_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {string}
     */
    point_group() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_point_group(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * xyz per atom, f32.
     * @returns {number}
     */
    positions_ptr() {
        const ret = wasm.engine_positions_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The same buffer as a typed-array view straight onto WASM memory (no copy). The view is
     * invalidated when the topology changes or WASM memory grows: re-fetch after `version`
     * changes.
     * @returns {Float32Array}
     */
    positions_view() {
        const ret = wasm.engine_positions_view(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} atom
     */
    ring_flip(atom) {
        const ret = wasm.engine_ring_flip(this.__wbg_ptr, atom);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} a
     * @param {number} b
     * @param {number} order
     */
    set_bond_order(a, b, order) {
        const ret = wasm.engine_set_bond_order(this.__wbg_ptr, a, b, order);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} i
     * @param {number} q
     */
    set_charge(i, q) {
        wasm.engine_set_charge(this.__wbg_ptr, i, q);
    }
    /**
     * @param {number} i
     * @param {number} el
     */
    set_element(i, el) {
        const ret = wasm.engine_set_element(this.__wbg_ptr, i, el);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} i
     * @param {number} mass_number
     */
    set_isotope(i, mass_number) {
        wasm.engine_set_isotope(this.__wbg_ptr, i, mass_number);
    }
    /**
     * Overwrite atom positions (3n floats) keeping the topology.
     * @param {Float32Array | number[]} xyz
     */
    set_positions(xyz) {
        const ptr0 = passArrayF32ToWasm0(xyz, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_set_positions(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    set_reference() {
        wasm.engine_set_reference(this.__wbg_ptr);
    }
    /**
     * Use a MOL file of the same molecule as the comparison reference.
     * @param {string} text
     */
    set_reference_molfile(text) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.engine_set_reference_molfile(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} max_steps
     * @returns {number}
     */
    settle(max_steps) {
        const ret = wasm.engine_settle(this.__wbg_ptr, max_steps);
        return ret;
    }
    /**
     * @returns {boolean}
     */
    settled() {
        const ret = wasm.engine_settled(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @param {number} el
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    sketch_add_atom(el, x, y) {
        const ret = wasm.engine_sketch_add_atom(this.__wbg_ptr, el, x, y);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @param {number} a
     * @param {number} b
     * @param {number} order
     */
    sketch_bond(a, b, order) {
        const ret = wasm.engine_sketch_bond(this.__wbg_ptr, a, b, order);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} n
     * @param {boolean} aromatic
     * @param {number} x
     * @param {number} y
     * @param {number} atom
     * @param {number} bond_a
     * @param {number} bond_b
     */
    sketch_ring(n, aromatic, x, y, atom, bond_a, bond_b) {
        const ret = wasm.engine_sketch_ring(this.__wbg_ptr, n, aromatic, x, y, atom, bond_a, bond_b);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @returns {string}
     */
    smiles() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_smiles(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} el
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @returns {number}
     */
    spawn(el, x, y, z) {
        const ret = wasm.engine_spawn(this.__wbg_ptr, el, x, y, z);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * Advance the force-field relaxation by up to `n` gradient steps; returns the energy.
     * @param {number} n
     * @returns {number}
     */
    step(n) {
        const ret = wasm.engine_step(this.__wbg_ptr, n);
        return ret;
    }
    /**
     * @returns {number}
     */
    stick_count() {
        const ret = wasm.engine_stick_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * (atom a, atom b, bond index, flags) per drawn bond line, u32.
     * @returns {number}
     */
    stick_meta_ptr() {
        const ret = wasm.engine_stick_meta_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * (start xyz, end xyz) per drawn bond line, f32.
     * @returns {number}
     */
    sticks_ptr() {
        const ret = wasm.engine_sticks_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {string}
     */
    summary() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_summary(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * [bond, angle, torsion, out-of-plane, van der Waals, restraint, total, max force], f32.
     * @returns {number}
     */
    terms_ptr() {
        const ret = wasm.engine_terms_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} a
     * @param {number} b
     * @returns {Float32Array}
     */
    torsion_profile(a, b) {
        const ret = wasm.engine_torsion_profile(this.__wbg_ptr, a, b);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {number}
     */
    twist_angle() {
        const ret = wasm.engine_twist_angle(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} a
     * @param {number} b
     * @returns {number}
     */
    twist_begin(a, b) {
        const ret = wasm.engine_twist_begin(this.__wbg_ptr, a, b);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
    twist_end() {
        wasm.engine_twist_end(this.__wbg_ptr);
    }
    /**
     * @param {number} delta_rad
     */
    twist_set(delta_rad) {
        wasm.engine_twist_set(this.__wbg_ptr, delta_rad);
    }
    /**
     * @returns {boolean}
     */
    unfold_begin() {
        const ret = wasm.engine_unfold_begin(this.__wbg_ptr);
        return ret !== 0;
    }
    unfold_end() {
        wasm.engine_unfold_end(this.__wbg_ptr);
    }
    /**
     * @param {number} t
     */
    unfold_morph(t) {
        wasm.engine_unfold_morph(this.__wbg_ptr, t);
    }
    /**
     * Bumps whenever buffer addresses or lengths may have changed.
     * @returns {number}
     */
    version() {
        const ret = wasm.engine_version(this.__wbg_ptr);
        return ret >>> 0;
    }
    wake() {
        wasm.engine_wake(this.__wbg_ptr);
    }
}
if (Symbol.dispose) Engine.prototype[Symbol.dispose] = Engine.prototype.free;

/**
 * Search the Chemical Atlas; returns JSON {molecules, reactions, constants}.
 * @param {string} query
 * @returns {string}
 */
export function atlas_search(query) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(query, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.atlas_search(ptr0, len0);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * Element table as JSON (built-in elements plus registered custom ones).
 * @returns {string}
 */
export function elements_json() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.elements_json();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Register a hypothetical element and return its element id.
 * @param {string} symbol
 * @param {string} name
 * @param {number} mass
 * @param {number} en
 * @param {number} valence
 * @param {number} lone_pairs
 * @param {number} rcov
 * @param {number} rvdw
 * @param {number} color
 * @param {boolean} metal
 * @returns {number}
 */
export function register_element(symbol, name, mass, en, valence, lone_pairs, rcov, rvdw, color, metal) {
    const val3 = +mass;
    const val4 = +en;
    const val5 = +valence;
    const val6 = +lone_pairs;
    const val7 = +rcov;
    const val8 = +rvdw;
    const val9 = +color;
    const val10 = +metal;
    let ptr0, len0, ptr1, len1;
    try {
        ptr0 = passStringToWasm0(symbol, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        len1 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
        throw e;
    }
    const ret = wasm.register_element(ptr0, len0, ptr1, len1, val3, val4, val5, val6, val7, val8, val9, val10);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return ret[0];
}

/**
 * Save a named ligand (attachment SMILES with one `*`).
 * @param {string} name
 * @param {string} smiles
 */
export function register_ligand(name, smiles) {
    let ptr0, len0, ptr1, len1;
    try {
        ptr0 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passStringToWasm0(smiles, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        len1 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
        throw e;
    }
    const ret = wasm.register_ligand(ptr0, len0, ptr1, len1);
    if (ret[1]) {
        throw takeFromExternrefTable0(ret[0]);
    }
}

/**
 * Check a SMILES string without loading it; returns its molecular formula.
 * @param {string} smiles
 * @returns {string}
 */
export function smiles_formula(smiles) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(smiles, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.smiles_formula(ptr0, len0);
        var ptr2 = ret[0];
        var len2 = ret[1];
        if (ret[3]) {
            ptr2 = 0; len2 = 0;
            throw takeFromExternrefTable0(ret[2]);
        }
        deferred3_0 = ptr2;
        deferred3_1 = len2;
        return getStringFromWasm0(ptr2, len2);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_208446807d0d1e30: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(Slice(F32)) -> NamedExternref("Float32Array")`.
            const ret = getArrayF32FromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./valence_core_bg.js": import0,
    };
}

const EngineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_engine_free(ptr, 1));

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat32ArrayMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('valence_core_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
