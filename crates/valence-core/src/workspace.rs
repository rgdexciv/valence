//! The live workspace: one molecular graph, its force field and solver, and the contiguous
//! buffers the renderer reads straight out of WASM memory. Pure Rust (no JS types) so the
//! whole engine runs headless under `cargo test`.

use crate::atlas::catalog::esc;
use crate::atlas::elements as E;
use crate::chemistry::inorganic::{self, Lattice};
use crate::chemistry::orbitals::{self, Grid};
use crate::chemistry::organic;
use crate::math::*;
use crate::mechanics::forcefield::{DihRestraint, ForceField};
use crate::mechanics::layout::{fit_2d, layout, layout_partial, L};
use crate::mechanics::solver::Solver;
use crate::mechanics::vsepr::{self, add_hydrogens, enforce_stereo_seeds, open_directions, perceive, seed_from_flat, Center, Geom};
use crate::topology::graph::{Atom, Molecule, StereoSpec, AROMATIC, IMPLICIT_H};
use crate::topology::smiles::{parse_molfile, parse_smiles, to_molfile, to_smiles};
use nalgebra::{Matrix3, Vector3};
use std::collections::HashMap;
use std::f64::consts::PI;

struct Twist {
    i: usize,
    j: usize,
    k: usize,
    l: usize,
    start: f64,
    target: f64,
}

struct Unfold {
    from: Vec<V3>,
    to: Vec<V3>,
    flat_mol: Molecule,
}

#[derive(Default)]
pub struct Workspace {
    pub mol: Molecule,
    pub centers: Vec<Center>,
    pub ff: ForceField,
    pub solver: Solver,
    /// 3n coordinates the solver works on.
    pub x: Vec<f64>,
    /// true: 2D sketch with implicit hydrogens. false: 3D model, every atom explicit.
    pub flat: bool,
    /// Bumped whenever atom or bond counts may have changed (buffers must be re-read).
    pub version: u32,
    pub pos_buf: Vec<f32>,
    pub el_buf: Vec<u16>,
    pub bond_buf: Vec<u32>,
    pub stick_buf: Vec<f32>,
    pub stick_meta: Vec<u32>,
    pub charge_buf: Vec<f32>,
    pub ao_buf: Vec<f32>,
    pub terms_buf: [f32; 8],
    pub dipole_buf: [f32; 4],
    pub ghost_buf: Vec<f32>,
    pub grid: Grid,
    pub lattice: Lattice,
    stick_ref: Vec<u32>,
    reference: Option<(Vec<V3>, f64)>,
    twist: Option<Twist>,
    flip: Vec<DihRestraint>,
    flip_ttl: i64,
    chiral_ttl: i64,
    unfold: Option<Unfold>,
    frag_cache: HashMap<String, (Molecule, usize, usize)>,
}

/// Fold a hydrogen-implicit molecule into a relaxed 3D structure, headless.
pub fn relax_standalone(mut m: Molecule) -> Molecule {
    layout(&mut m);
    seed_from_flat(&mut m);
    add_hydrogens(&mut m);
    enforce_stereo_seeds(&mut m);
    let centers = perceive(&m);
    let mut ff = ForceField::build(&m, &centers);
    ff.set_chirals(&m.stereo, m.n());
    let mut x: Vec<f64> = m.positions().into_iter().flatten().collect();
    let mut s = Solver::new(m.n());
    s.minimize(&mut ff, &mut x, 500, 0.5);
    ff.chirals.clear();
    s.minimize(&mut ff, &mut x, 2500, 0.05);
    for i in 0..m.n() {
        m.atom_mut(i).pos = [x[i * 3], x[i * 3 + 1], x[i * 3 + 2]];
    }
    m.stereo.clear();
    m
}

fn leaving_score(mol: &Molecule, l: usize) -> i32 {
    let a = mol.atom(l);
    match a.el {
        53 => 10,
        35 => 9,
        17 => 8,
        8 if a.charge > 0 => 9,
        8 if mol.nbrs(l).iter().any(|&w| mol.atom(w).el == 16 && mol.degree(w) >= 3) => 9,
        7 if a.charge > 0 => 7,
        9 | 16 => 3,
        8 => 2,
        7 => 1,
        _ => 0,
    }
}

fn kabsch(reference: &[V3], current: &[V3]) -> (f64, Vec<V3>) {
    let n = reference.len().min(current.len());
    if n == 0 {
        return (0.0, vec![]);
    }
    let v = |p: &V3| Vector3::new(p[0], p[1], p[2]);
    let (mut rc, mut cc) = (Vector3::zeros(), Vector3::zeros());
    for i in 0..n {
        rc += v(&reference[i]);
        cc += v(&current[i]);
    }
    rc /= n as f64;
    cc /= n as f64;
    let mut h = Matrix3::zeros();
    for i in 0..n {
        h += (v(&reference[i]) - rc) * (v(&current[i]) - cc).transpose();
    }
    let svd = h.svd(true, true);
    let (u, vt) = (svd.u.unwrap(), svd.v_t.unwrap());
    let d = (vt.transpose() * u.transpose()).determinant().signum();
    let rot = vt.transpose() * Matrix3::from_diagonal(&Vector3::new(1.0, 1.0, d)) * u.transpose();
    let mut out = Vec::with_capacity(n);
    let mut ss = 0.0;
    for i in 0..n {
        let q = rot * (v(&reference[i]) - rc) + cc;
        ss += (q - v(&current[i])).norm_squared();
        out.push([q.x, q.y, q.z]);
    }
    ((ss / n as f64).sqrt(), out)
}

impl Workspace {
    pub fn new() -> Workspace {
        Workspace { flat: true, ..Default::default() }
    }

    pub fn clear(&mut self) {
        self.mol = Molecule::new();
        self.flat = true;
        self.reference = None;
        self.ghost_buf.clear();
        self.refresh();
    }

    // ---------------------------------------------------------------- buffers

    /// Rebuild everything that depends on topology. Call after any graph edit.
    pub fn refresh(&mut self) {
        let n = self.mol.n();
        self.twist = None;
        self.flip.clear();
        self.flip_ttl = 0;
        self.unfold = None;
        self.el_buf = (0..n).map(|i| self.mol.atom(i).el).collect();
        let bonds = self.mol.bond_list();
        self.bond_buf.clear();
        for &(a, b, o) in &bonds {
            self.bond_buf.extend_from_slice(&[a as u32, b as u32, o as u32]);
        }
        if self.flat {
            for i in 0..n {
                let f = self.mol.atom(i).flat;
                self.mol.atom_mut(i).pos = [f[0], f[1], 0.0];
            }
            self.centers.clear();
            self.ff = ForceField::default();
            self.solver = Solver::new(n);
            self.solver.settled = true;
            self.charge_buf = vec![0.0; n];
        } else {
            self.centers = perceive(&self.mol);
            self.ff = ForceField::build(&self.mol, &self.centers);
            self.solver = Solver::new(n);
            self.charge_buf = organic::partial_charges(&self.mol, &self.centers).into_iter().map(|q| q as f32).collect();
        }
        self.x = self.mol.positions().into_iter().flatten().collect();
        // one stick per bond line: double and triple bonds draw as parallel lines
        self.stick_meta.clear();
        self.stick_ref.clear();
        let rings = self.mol.rings();
        for (bi, &(a, b, o)) in bonds.iter().enumerate() {
            let lines = match o {
                2 | AROMATIC => 2,
                3 => 3,
                _ => 1,
            };
            // second lines of ring bonds go inside the smallest ring they belong to
            let inside = rings
                .iter()
                .filter_map(|r| {
                    let k = r.iter().position(|&w| w == a)?;
                    let (next, prev) = (r[(k + 1) % r.len()], r[(k + r.len() - 1) % r.len()]);
                    match b {
                        _ if b == next => Some((r.len(), prev)),
                        _ if b == prev => Some((r.len(), next)),
                        _ => None,
                    }
                })
                .min()
                .map(|x| x.1);
            let rf = inside
                .or_else(|| self.mol.nbrs(a).into_iter().find(|&w| w != b))
                .or_else(|| self.mol.nbrs(b).into_iter().find(|&w| w != a));
            for s in 0..lines {
                let thin = o == AROMATIC && s == 1;
                let ring = inside.is_some();
                self.stick_meta.extend_from_slice(&[a as u32, b as u32, bi as u32, (o as u32) << 8 | (s as u32) << 4 | (ring as u32) << 1 | thin as u32]);
                self.stick_ref.push(rf.map(|w| w as u32).unwrap_or(u32::MAX));
            }
        }
        self.sync();
        self.version = self.version.wrapping_add(1);
    }

    /// Copy solver coordinates into the render buffers.
    pub fn sync(&mut self) {
        let n = self.mol.n();
        self.pos_buf.resize(n * 3, 0.0);
        for i in 0..n {
            let p = [self.x[i * 3], self.x[i * 3 + 1], self.x[i * 3 + 2]];
            self.mol.atom_mut(i).pos = p;
            self.pos_buf[i * 3] = p[0] as f32;
            self.pos_buf[i * 3 + 1] = p[1] as f32;
            self.pos_buf[i * 3 + 2] = p[2] as f32;
        }
        let ns = self.stick_meta.len() / 4;
        self.stick_buf.resize(ns * 6, 0.0);
        for s in 0..ns {
            let (a, b) = (self.stick_meta[s * 4] as usize, self.stick_meta[s * 4 + 1] as usize);
            let flags = self.stick_meta[s * 4 + 3];
            let (order, slot) = ((flags >> 8) as u8, ((flags >> 4) & 15) as f64);
            let (pa, pb) = (self.mol.atom(a).pos, self.mol.atom(b).pos);
            let mut off = [0.0; 3];
            // how much shorter each end of an inner line is
            let mut trim = 0.0;
            if order != 1 {
                let axis = unit(sub(pb, pa));
                let rf = self.stick_ref[s];
                let in_ring = flags & 2 != 0;
                let side = if self.flat && !in_ring {
                    // on the drafting grid the parallel lines must stay in the plane
                    unit([-axis[1], axis[0], 0.0])
                } else if rf != u32::MAX {
                    let r = sub(self.mol.atom(rf as usize).pos, pa);
                    let p = sub(r, scale(axis, dot(r, axis)));
                    if norm(p) > 0.05 {
                        unit(p)
                    } else {
                        perp(axis)
                    }
                } else {
                    perp(axis)
                };
                let inner = slot > 0.5 && (order == AROMATIC || (order == 2 && self.flat && in_ring));
                if inner {
                    trim = 0.17;
                }
                let d = match order {
                    // skeletal drawings keep one line on the ring and put the other inside it
                    2 if self.flat && in_ring => slot * 0.21,
                    2 => (slot - 0.5) * 0.24,
                    3 => (slot - 1.0) * 0.22,
                    _ => slot * 0.24, // aromatic: full line plus an inner companion
                };
                off = scale(side, d);
            }
            let along = scale(unit(sub(pb, pa)), trim);
            let (s0, s1) = (add(add(pa, off), along), sub(add(pb, off), along));
            for c in 0..3 {
                self.stick_buf[s * 6 + c] = s0[c] as f32;
                self.stick_buf[s * 6 + 3 + c] = s1[c] as f32;
            }
        }
        // cheap ambient occlusion: how crowded each atom is
        self.ao_buf.resize(n, 1.0);
        for i in 0..n {
            let pi = self.mol.atom(i).pos;
            let mut occ = 0.0;
            for j in 0..n {
                if i != j {
                    let d = dist(pi, self.mol.atom(j).pos);
                    if d < 3.6 {
                        let w = 1.0 - d / 3.6;
                        occ += w * w;
                    }
                }
            }
            self.ao_buf[i] = (1.0 / (1.0 + 0.32 * occ)) as f32;
        }
        for (k, t) in self.ff.terms.iter().enumerate() {
            self.terms_buf[k] = *t as f32;
        }
        self.terms_buf[6] = self.solver.energy as f32;
        self.terms_buf[7] = self.solver.fmax as f32;
    }

    // ---------------------------------------------------------------- loading

    /// Load a SMILES string onto the 2D grid; with `fold`, start folding it into 3D at once.
    pub fn load_smiles(&mut self, s: &str, fold: bool) -> Result<(), String> {
        let mut m = parse_smiles(s)?;
        if (0..m.n()).any(|i| m.atom(i).el == 0) {
            return Err("'*' attachment points only make sense inside a fragment".into());
        }
        layout(&mut m);
        self.mol = m;
        self.flat = true;
        self.reference = None;
        self.ghost_buf.clear();
        self.refresh();
        if fold {
            self.fold();
        }
        Ok(())
    }

    /// Load a MOL file. 3D files (or files with explicit hydrogens) open as models; 2D files
    /// open on the drafting grid. Returns true when the result is a 3D model.
    pub fn load_molfile(&mut self, text: &str) -> Result<bool, String> {
        let (mut m, is3d) = parse_molfile(text)?;
        let explicit = is3d || (0..m.n()).any(|i| m.atom(i).el == 1);
        if !explicit {
            let bonds = m.bond_list();
            if !bonds.is_empty() {
                let mean: f64 = bonds
                    .iter()
                    .map(|&(a, b, _)| {
                        let (p, q) = (m.atom(a).flat, m.atom(b).flat);
                        ((p[0] - q[0]).powi(2) + (p[1] - q[1]).powi(2)).sqrt()
                    })
                    .sum::<f64>()
                    / bonds.len() as f64;
                if mean > 1e-3 {
                    for i in 0..m.n() {
                        let f = m.atom(i).flat;
                        m.atom_mut(i).flat = [f[0] * L / mean, f[1] * L / mean];
                    }
                }
            }
        }
        self.mol = m;
        self.flat = !explicit;
        self.reference = None;
        self.ghost_buf.clear();
        self.refresh();
        Ok(explicit)
    }

    pub fn smiles(&self) -> String {
        if self.flat {
            return to_smiles(&self.mol, &[]);
        }
        let mut chiral = vec![false; self.mol.n()];
        for (i, _) in organic::stereocenters(&self.mol, &self.centers) {
            chiral[i] = true;
        }
        to_smiles(&self.mol, &chiral)
    }

    pub fn molfile(&self) -> String {
        to_molfile(&self.mol, "Valence", self.flat)
    }

    // ---------------------------------------------------------------- mirroring

    /// Serialise the workspace losslessly, so a second device can rebuild exactly this state:
    /// both coordinate sets, implicit-hydrogen counts, aromatic flags, stereo seeds and the
    /// mode. A MOL file loses several of these. Elements travel by symbol, so custom elements
    /// only need the same symbol on the other side.
    pub fn export_state(&self) -> String {
        let bonds = self.mol.bond_list();
        let mut s = format!("VLS1 {} {} {} {}\n", self.flat as u8, self.mol.n(), bonds.len(), self.mol.stereo.len());
        for i in 0..self.mol.n() {
            let a = self.mol.atom(i);
            let sym = if a.el == 0 { "*" } else { E::el(a.el).sym };
            s.push_str(&format!(
                "a {} {} {} {} {} {} {} {} {} {}\n",
                sym, a.charge, a.isotope, a.aromatic as u8, a.hcount, a.flat[0], a.flat[1], a.pos[0], a.pos[1], a.pos[2]
            ));
        }
        for (a, b, o) in bonds {
            s.push_str(&format!("b {a} {b} {o}\n"));
        }
        for st in &self.mol.stereo {
            s.push_str(&format!("s {} {} {} {} {} {}\n", st.center, st.nbrs[0], st.nbrs[1], st.nbrs[2], st.nbrs[3], st.sign));
        }
        s
    }

    /// Rebuild a workspace written by `export_state`. The text comes from another device, so
    /// every field is checked before anything is replaced.
    pub fn import_state(&mut self, text: &str) -> Result<(), String> {
        const MAX_ATOMS: usize = 4000;
        let bad = |what: &str| format!("state: bad {what}");
        let mut lines = text.lines();
        let head: Vec<&str> = lines.next().unwrap_or("").split_whitespace().collect();
        if head.len() != 5 || head[0] != "VLS1" {
            return Err(bad("header"));
        }
        let num = |s: &str| s.parse::<usize>().map_err(|_| bad("count"));
        let flat = match head[1] {
            "0" => false,
            "1" => true,
            _ => return Err(bad("mode")),
        };
        let (na, nb, ns) = (num(head[2])?, num(head[3])?, num(head[4])?);
        if na > MAX_ATOMS || nb > MAX_ATOMS * 4 || ns > MAX_ATOMS {
            return Err("state: too large".into());
        }
        let mut m = Molecule::new();
        let coord = |s: &str| -> Result<f64, String> {
            let v: f64 = s.parse().map_err(|_| bad("coordinate"))?;
            if v.is_finite() && v.abs() < 1e5 {
                Ok(v)
            } else {
                Err(bad("coordinate"))
            }
        };
        for _ in 0..na {
            let f: Vec<&str> = lines.next().ok_or_else(|| bad("atom list"))?.split_whitespace().collect();
            if f.len() != 11 || f[0] != "a" {
                return Err(bad("atom"));
            }
            let el = if f[1] == "*" { 0 } else { E::by_symbol(f[1]).ok_or_else(|| format!("state: unknown element '{}'", f[1]))? };
            let mut a = Atom::new(el);
            a.charge = f[2].parse::<i8>().map_err(|_| bad("charge"))?.clamp(-9, 9);
            a.isotope = f[3].parse::<u16>().map_err(|_| bad("isotope"))?.min(999);
            a.aromatic = f[4] == "1";
            a.hcount = f[5].parse::<i8>().map_err(|_| bad("hydrogen count"))?.clamp(-1, 8);
            a.flat = [coord(f[6])?, coord(f[7])?];
            a.pos = [coord(f[8])?, coord(f[9])?, coord(f[10])?];
            m.add_atom(a);
        }
        for _ in 0..nb {
            let f: Vec<&str> = lines.next().ok_or_else(|| bad("bond list"))?.split_whitespace().collect();
            if f.len() != 4 || f[0] != "b" {
                return Err(bad("bond"));
            }
            let order: u8 = f[3].parse().map_err(|_| bad("bond order"))?;
            if !(1..=AROMATIC).contains(&order) {
                return Err(bad("bond order"));
            }
            m.add_bond(num(f[1])?, num(f[2])?, order)?;
        }
        for _ in 0..ns {
            let f: Vec<&str> = lines.next().ok_or_else(|| bad("stereo list"))?.split_whitespace().collect();
            if f.len() != 7 || f[0] != "s" {
                return Err(bad("stereo"));
            }
            let idx = |s: &str| -> Result<u32, String> {
                let v: u32 = s.parse().map_err(|_| bad("stereo"))?;
                if v as usize >= na && v != IMPLICIT_H {
                    return Err(bad("stereo"));
                }
                Ok(v)
            };
            let sign: i8 = f[6].parse().map_err(|_| bad("stereo"))?;
            let center = idx(f[1])?;
            let nbrs = [idx(f[2])?, idx(f[3])?, idx(f[4])?, idx(f[5])?];
            // the centre is a real atom; its four neighbours are distinct and are not the centre
            // (at most one may be the implicit hydrogen)
            if center == IMPLICIT_H
                || nbrs.contains(&center)
                || (0..4).any(|a| (a + 1..4).any(|b| nbrs[a] == nbrs[b]))
            {
                return Err(bad("stereo"));
            }
            m.stereo.push(StereoSpec { center, nbrs, sign: sign.signum() });
        }
        self.mol = m;
        self.flat = flat;
        self.reference = None;
        self.ghost_buf.clear();
        self.refresh();
        Ok(())
    }

    /// Overwrite atom positions (3n floats) without touching the topology: the stage snaps
    /// to the controller's settled geometry this way. In 2D these are grid coordinates.
    pub fn set_positions(&mut self, xyz: &[f32]) -> Result<(), String> {
        let n = self.mol.n();
        if xyz.len() != n * 3 {
            return Err("positions: wrong length".into());
        }
        if self.unfold.is_some() {
            return Err("positions: busy unfolding".into());
        }
        if !xyz.iter().all(|v| v.is_finite() && v.abs() < 1e5) {
            return Err("positions: coordinate out of range".into());
        }
        for i in 0..n {
            let p = [xyz[i * 3] as f64, xyz[i * 3 + 1] as f64, if self.flat { 0.0 } else { xyz[i * 3 + 2] as f64 }];
            if self.flat {
                self.mol.atom_mut(i).flat = [p[0], p[1]];
            }
            self.x[i * 3..i * 3 + 3].copy_from_slice(&p);
        }
        self.sync();
        Ok(())
    }

    // ---------------------------------------------------------------- simulation

    pub fn wake(&mut self) {
        if !self.flat {
            self.solver.wake();
        }
    }

    fn load_restraints(&mut self) {
        self.ff.restraints.clear();
        self.ff.restraints.extend(self.flip.iter().cloned());
        if let Some(t) = &self.twist {
            self.ff.restraints.push(DihRestraint { i: t.i as u32, j: t.j as u32, k: t.k as u32, l: t.l as u32, phi0: t.target, k_r: 9.0 });
        }
    }

    /// Advance the live relaxation by up to `n` gradient steps. Returns the energy.
    pub fn step(&mut self, n: u32) -> f64 {
        if self.flat || self.mol.n() == 0 || self.unfold.is_some() {
            return self.solver.energy;
        }
        if self.solver.settled {
            if self.chiral_ttl > 0 || !self.ff.chirals.is_empty() {
                self.ff.chirals.clear();
                self.chiral_ttl = 0;
                self.solver.wake();
            } else {
                return self.solver.energy;
            }
        }
        self.load_restraints();
        self.solver.run(&mut self.ff, &mut self.x, n as usize);
        if self.chiral_ttl > 0 {
            self.chiral_ttl -= n as i64;
            if self.chiral_ttl <= 0 {
                self.ff.chirals.clear();
                self.solver.wake();
            }
        }
        if self.flip_ttl > 0 {
            self.flip_ttl -= n as i64;
            let done = self.flip.iter().all(|r| {
                let p = |a: u32| [self.x[a as usize * 3], self.x[a as usize * 3 + 1], self.x[a as usize * 3 + 2]];
                wrap(dihedral(p(r.i), p(r.j), p(r.k), p(r.l)) - r.phi0).abs() < 0.25
            });
            if done || self.flip_ttl <= 0 {
                self.flip.clear();
                self.flip_ttl = 0;
                self.solver.wake();
            }
        }
        self.sync();
        self.solver.energy
    }

    /// Headless: relax until converged (or `max_steps`). Returns the energy.
    pub fn settle(&mut self, max_steps: u32) -> f64 {
        let mut left = max_steps as i64;
        loop {
            self.step(50);
            left -= 50;
            let busy = !self.solver.settled || !self.ff.chirals.is_empty() || !self.flip.is_empty();
            if !busy || left <= 0 {
                break;
            }
        }
        self.sync();
        self.solver.energy
    }

    // ---------------------------------------------------------------- 2D <-> 3D

    /// The fold: rationalise the sketch (aromaticity, implicit hydrogens), lift it off the
    /// plane and hand it to the live solver, which carries it to the 3D minimum.
    pub fn fold(&mut self) {
        if !self.flat || self.mol.n() == 0 {
            return;
        }
        organic::perceive_aromaticity(&mut self.mol);
        seed_from_flat(&mut self.mol);
        add_hydrogens(&mut self.mol);
        enforce_stereo_seeds(&mut self.mol);
        self.flat = false;
        let specs = self.mol.stereo.clone();
        self.refresh();
        self.ff.set_chirals(&specs, self.mol.n());
        self.chiral_ttl = if self.ff.chirals.is_empty() { 0 } else { 600 };
        self.mol.stereo.clear();
        self.solver.wake();
    }

    /// Prepare the reverse animation: compute a 2D layout aligned with the current view.
    pub fn unfold_begin(&mut self) -> bool {
        if self.flat || self.mol.n() == 0 {
            return false;
        }
        let (mut hm, back) = self.mol.without_hydrogens();
        layout(&mut hm);
        let mut src: Vec<[f64; 2]> = (0..hm.n()).map(|i| hm.atom(i).flat).collect();
        let dst: Vec<[f64; 2]> = back.iter().map(|&i| [self.mol.atom(i).pos[0], self.mol.atom(i).pos[1]]).collect();
        fit_2d(&mut src, &dst);
        let n = self.mol.n();
        let mut to = vec![[0.0; 3]; n];
        let mut has = vec![false; n];
        for (j, &i) in back.iter().enumerate() {
            hm.atom_mut(j).flat = src[j];
            to[i] = [src[j][0], src[j][1], 0.0];
            has[i] = true;
        }
        for i in 0..n {
            if !has[i] {
                // a folded-away hydrogen collapses into its parent
                if let Some(&p) = self.mol.nbrs(i).first() {
                    to[i] = to[p];
                }
            }
        }
        self.unfold = Some(Unfold { from: self.mol.positions(), to, flat_mol: hm });
        true
    }

    pub fn unfold_morph(&mut self, t: f64) {
        if let Some(u) = &self.unfold {
            let t = t.clamp(0.0, 1.0);
            for i in 0..u.from.len().min(self.x.len() / 3) {
                for c in 0..3 {
                    self.x[i * 3 + c] = u.from[i][c] + (u.to[i][c] - u.from[i][c]) * t;
                }
            }
            self.sync();
        }
    }

    pub fn unfold_end(&mut self) {
        if let Some(u) = self.unfold.take() {
            self.mol = u.flat_mol;
            self.flat = true;
            self.refresh();
        }
    }

    // ---------------------------------------------------------------- sketching (2D)

    pub fn sketch_add_atom(&mut self, el: u16, x: f64, y: f64) -> Result<usize, String> {
        if !self.flat {
            return Err("sketching happens on the 2D grid".into());
        }
        let mut a = Atom::new(el);
        a.flat = [x, y];
        let i = self.mol.add_atom(a);
        self.mol.stereo.clear();
        self.refresh();
        Ok(i)
    }

    /// Create a bond, or change the order of an existing one. Order 0 cycles 1 -> 2 -> 3 -> 1.
    pub fn sketch_bond(&mut self, a: usize, b: usize, order: u8) -> Result<(), String> {
        if !self.flat {
            return Err("sketching happens on the 2D grid".into());
        }
        if a >= self.mol.n() || b >= self.mol.n() || a == b {
            return Err("pick two different atoms".into());
        }
        match self.mol.g.find_edge(crate::topology::graph::ni(a), crate::topology::graph::ni(b)) {
            Some(e) => {
                let cur = self.mol.g[e].order;
                let next = if order == 0 {
                    match cur {
                        1 => 2,
                        2 => 3,
                        _ => 1,
                    }
                } else {
                    order
                };
                self.mol.g[e].order = next;
                if next != AROMATIC {
                    for &i in &[a, b] {
                        if !self.mol.nbrs(i).iter().any(|&w| self.mol.order(i, w) == AROMATIC) {
                            self.mol.atom_mut(i).aromatic = false;
                        }
                    }
                }
            }
            None => {
                self.mol.add_bond(a, b, if order == 0 { 1 } else { order })?;
            }
        }
        self.mol.stereo.clear();
        self.refresh();
        Ok(())
    }

    pub fn sketch_move(&mut self, i: usize, x: f64, y: f64) {
        if self.flat && i < self.mol.n() {
            self.mol.atom_mut(i).flat = [x, y];
            self.x[i * 3] = x;
            self.x[i * 3 + 1] = y;
            self.sync();
        }
    }

    pub fn set_element(&mut self, i: usize, el: u16) -> Result<(), String> {
        if i >= self.mol.n() {
            return Err("no such atom".into());
        }
        if !self.flat {
            return Err("change elements on the 2D grid, or attach a new atom in 3D".into());
        }
        let a = self.mol.atom_mut(i);
        a.el = el;
        a.hcount = -1;
        a.charge = 0;
        a.aromatic = false;
        for w in self.mol.nbrs(i) {
            if self.mol.order(i, w) == AROMATIC {
                let e = self.mol.g.find_edge(crate::topology::graph::ni(i), crate::topology::graph::ni(w)).unwrap();
                self.mol.g[e].order = 1;
            }
        }
        self.refresh();
        Ok(())
    }

    /// Drop an n-membered ring on the grid: free-standing, fused onto a bond, or hung on an atom.
    pub fn sketch_ring(&mut self, n: usize, aromatic: bool, x: f64, y: f64, atom: i32, bond_a: i32, bond_b: i32) -> Result<(), String> {
        if !self.flat {
            return Err("sketching happens on the 2D grid".into());
        }
        if !(3..=8).contains(&n) {
            return Err("ring size must be 3 to 8".into());
        }
        let n0 = self.mol.n();
        let mut placed = vec![true; n0];
        let mut ring: Vec<usize> = vec![];
        let fused = bond_a >= 0 && bond_b >= 0 && (bond_a as usize) < n0 && (bond_b as usize) < n0 && self.mol.order(bond_a as usize, bond_b as usize) != 0;
        if fused {
            ring.push(bond_a as usize);
            ring.push(bond_b as usize);
        } else if atom >= 0 && (atom as usize) < n0 {
            ring.push(atom as usize);
        }
        let fresh = ring.is_empty();
        while ring.len() < n {
            let mut a = Atom::new(6);
            a.flat = [x, y];
            ring.push(self.mol.add_atom(a));
            placed.push(false);
        }
        for k in 0..n {
            let (a, b) = (ring[k], ring[(k + 1) % n]);
            if self.mol.order(a, b) == 0 {
                self.mol.add_bond(a, b, 1)?;
            }
        }
        if aromatic && n == 6 {
            // alternate double bonds; skip positions that would overload an existing atom
            for k in (0..n).step_by(2) {
                let (a, b) = (ring[k], ring[(k + 1) % n]);
                if fused && k == 0 {
                    continue;
                }
                if !self.mol.has_multiple_bond(a) && !self.mol.has_multiple_bond(b) {
                    let e = self.mol.g.find_edge(crate::topology::graph::ni(a), crate::topology::graph::ni(b)).unwrap();
                    self.mol.g[e].order = 2;
                }
            }
        }
        if fresh {
            let r = L / (2.0 * (PI / n as f64).sin());
            let start = PI / 2.0 - PI / n as f64 * ((n + 1) % 2) as f64;
            for (k, &a) in ring.iter().enumerate() {
                let ang = start + 2.0 * PI * k as f64 / n as f64;
                self.mol.atom_mut(a).flat = [x + r * ang.cos(), y + r * ang.sin()];
            }
        } else {
            layout_partial(&mut self.mol, &mut placed, false);
        }
        self.mol.stereo.clear();
        self.refresh();
        Ok(())
    }

    // ---------------------------------------------------------------- editing (both modes)

    fn free_valence(&self, i: usize) -> bool {
        let a = self.mol.atom(i);
        let vals = E::valences(a.el);
        match vals.last() {
            None => true,
            Some(&mx) => (self.mol.bos2(i) / 2) < mx as u32 + a.charge.max(0) as u32,
        }
    }

    fn fragment(&mut self, frag: &str) -> Result<(Molecule, usize, usize), String> {
        if let Some(f) = self.frag_cache.get(frag) {
            return Ok(f.clone());
        }
        let mut m = parse_smiles(frag)?;
        let dummies: Vec<usize> = (0..m.n()).filter(|&i| m.atom(i).el == 0).collect();
        if dummies.len() != 1 || m.degree(dummies[0]) != 1 {
            return Err("a fragment needs exactly one '*' attachment point with one bond".into());
        }
        let d = dummies[0];
        let a = m.nbrs(d)[0];
        m.atom_mut(d).el = 1;
        m.atom_mut(d).hcount = 0;
        let m = relax_standalone(m);
        self.frag_cache.insert(frag.to_string(), (m.clone(), a, d));
        Ok((m, a, d))
    }

    fn append(&mut self, m: &Molecule, skip: Option<usize>, xf: impl Fn(V3) -> V3) -> Vec<usize> {
        let mut map = vec![usize::MAX; m.n()];
        for i in 0..m.n() {
            if Some(i) == skip {
                continue;
            }
            let mut a = m.atom(i).clone();
            a.pos = xf(a.pos);
            a.flat = [a.pos[0], a.pos[1]];
            map[i] = self.mol.add_atom(a);
        }
        for (a, b, o) in m.bond_list() {
            if Some(a) != skip && Some(b) != skip {
                let _ = self.mol.add_bond(map[a], map[b], o);
            }
        }
        map
    }

    /// Attach a fragment (attachment SMILES such as "*C(C)(C)C") to `target`. Clicking a
    /// hydrogen replaces it; clicking a heavy atom uses a free valence or swaps out one of
    /// its hydrogens. Returns the index of the fragment's bonding atom.
    pub fn attach(&mut self, target: usize, frag: &str) -> Result<usize, String> {
        if target >= self.mol.n() {
            return Err("no such atom".into());
        }
        if self.flat {
            return self.attach_flat(target, frag);
        }
        let (fm, fa, fd) = self.fragment(frag)?;
        let mut host = target;
        let mut dir: Option<V3> = None;
        let mut drop: Option<usize> = None;
        let t = self.mol.atom(target).clone();
        if t.el == 1 && self.mol.degree(target) == 1 {
            host = self.mol.nbrs(target)[0];
            dir = Some(unit(sub(t.pos, self.mol.atom(host).pos)));
            drop = Some(target);
        } else if !E::is_metal(t.el) && !self.free_valence(target) {
            let h = self.mol.nbrs(target).into_iter().find(|&w| self.mol.atom(w).el == 1 && self.mol.degree(w) == 1);
            match h {
                Some(h) => {
                    dir = Some(unit(sub(self.mol.atom(h).pos, t.pos)));
                    drop = Some(h);
                }
                None => return Err(format!("{} has no free valence and no hydrogen to replace", E::el(t.el).sym)),
            }
        }
        if let Some(h) = drop {
            let last = self.mol.n() - 1;
            self.mol.remove_atoms(vec![h]);
            if host == last {
                host = h;
            }
        }
        let dir = dir.unwrap_or_else(|| open_directions(&self.mol, host, 1)[0]);
        let hp = self.mol.atom(host).pos;
        let len = E::el(self.mol.atom(host).el).rcov + E::el(fm.atom(fa).el).rcov;
        let anchor = add(hp, scale(dir, len));
        // rotate the fragment so its attachment vector points back at the host
        let uf = unit(sub(fm.atom(fd).pos, fm.atom(fa).pos));
        let want = scale(dir, -1.0);
        let ax = cross(uf, want);
        let (axis, ang) = if norm(ax) < 1e-6 {
            (perp(uf), if dot(uf, want) > 0.0 { 0.0 } else { PI })
        } else {
            (unit(ax), dot(uf, want).clamp(-1.0, 1.0).acos())
        };
        let fa_pos = fm.atom(fa).pos;
        let place = |p: V3, spin: f64| add(anchor, rotate(rotate(sub(p, fa_pos), axis, ang), dir, spin));
        // spin about the new bond to the least crowded orientation
        let existing: Vec<V3> = (0..self.mol.n()).filter(|&i| i != host).map(|i| self.mol.atom(i).pos).collect();
        let mut best = (f64::MAX, 0.0);
        for k in 0..12 {
            let spin = k as f64 * PI / 6.0;
            let mut score = 0.0;
            for i in 0..fm.n() {
                if i == fd {
                    continue;
                }
                let q = place(fm.atom(i).pos, spin);
                for e in &existing {
                    let d = dist(q, *e).max(0.5);
                    if d < 4.5 {
                        score += 1.0 / d.powi(6);
                    }
                }
            }
            if score < best.0 {
                best = (score, spin);
            }
        }
        let map = self.append(&fm, Some(fd), |p| place(p, best.1));
        let order = fm.order(fa, fd).max(1);
        self.mol.add_bond(host, map[fa], if order == AROMATIC { 1 } else { order })?;
        self.mol.stereo.clear();
        self.refresh();
        self.solver.wake();
        Ok(map[fa])
    }

    fn attach_flat(&mut self, target: usize, frag: &str) -> Result<usize, String> {
        let fm = parse_smiles(frag)?;
        let dummies: Vec<usize> = (0..fm.n()).filter(|&i| fm.atom(i).el == 0).collect();
        if dummies.len() != 1 || fm.degree(dummies[0]) != 1 {
            return Err("a fragment needs exactly one '*' attachment point with one bond".into());
        }
        let fd = dummies[0];
        let fa = fm.nbrs(fd)[0];
        let t = self.mol.atom(target).clone();
        if !E::is_metal(t.el) && self.mol.implicit_h(target) == 0 && !self.free_valence(target) {
            return Err(format!("{} has no free valence", E::el(t.el).sym));
        }
        if t.hcount > 0 {
            self.mol.atom_mut(target).hcount -= 1;
        }
        let n0 = self.mol.n();
        let mut placed = vec![true; n0];
        let map = self.append(&fm, Some(fd), |p| p);
        placed.resize(self.mol.n(), false);
        self.mol.add_bond(target, map[fa], 1)?;
        layout_partial(&mut self.mol, &mut placed, false);
        self.mol.stereo.clear();
        self.refresh();
        Ok(map[fa])
    }

    /// Place a new atom (with its hydrogens) in empty space. Returns its index.
    pub fn spawn(&mut self, el: u16, x: f64, y: f64, z: f64) -> Result<usize, String> {
        if self.flat {
            return self.sketch_add_atom(el, x, y);
        }
        let mut m = Molecule::new();
        m.add_atom(Atom::new(el));
        let m = relax_standalone(m);
        let p0 = m.atom(0).pos;
        let map = self.append(&m, None, |p| add(sub(p, p0), [x, y, z]));
        self.mol.stereo.clear();
        self.refresh();
        self.solver.wake();
        Ok(map[0])
    }

    /// Delete an atom. In 3D its hydrogens go with it and the neighbours are capped with H.
    pub fn delete_atom(&mut self, i: usize) -> Result<(), String> {
        if i >= self.mol.n() {
            return Err("no such atom".into());
        }
        if self.flat {
            self.mol.remove_atoms(vec![i]);
            self.refresh();
            return Ok(());
        }
        let pi = self.mol.atom(i).pos;
        let mut gone = vec![i];
        let is_h = self.mol.atom(i).el == 1;
        for w in self.mol.nbrs(i) {
            if self.mol.atom(w).el == 1 && self.mol.degree(w) == 1 {
                gone.push(w);
            } else if !is_h && !E::is_metal(self.mol.atom(w).el) && !E::valences(self.mol.atom(w).el).is_empty() {
                let order = match self.mol.order(i, w) {
                    2 => 2,
                    3 => 3,
                    _ => 1,
                };
                let pw = self.mol.atom(w).pos;
                let base = unit(sub(pi, pw));
                for k in 0..order {
                    let mut h = Atom::new(1);
                    h.hcount = 0;
                    let d = if k == 0 { base } else { unit(add(base, scale(perp(base), if k == 1 { 0.9 } else { -0.9 }))) };
                    h.pos = add(pw, scale(d, E::el(self.mol.atom(w).el).rcov + 0.31));
                    let j = self.mol.add_atom(h);
                    let _ = self.mol.add_bond(w, j, 1);
                }
            }
        }
        self.mol.remove_atoms(gone);
        self.refresh();
        self.solver.wake();
        Ok(())
    }

    /// Change a bond's order (0 removes it). In 3D the hydrogens on both ends are adjusted.
    pub fn set_bond_order(&mut self, a: usize, b: usize, order: u8) -> Result<(), String> {
        let ni = crate::topology::graph::ni;
        let e = self.mol.g.find_edge(ni(a), ni(b)).ok_or_else(|| "those atoms are not bonded".to_string())?;
        let old = self.mol.g[e].order;
        if order > 3 {
            return Err("bond order must be 0 to 3".into());
        }
        if self.flat {
            if order == 0 {
                self.mol.g.remove_edge(e);
                self.mol.stereo.clear();
                self.refresh();
                return Ok(());
            }
            return self.sketch_bond(a, b, order);
        }
        if old == AROMATIC {
            return Err("aromatic bonds can only be edited on the 2D grid".into());
        }
        if old == order {
            return Ok(());
        }
        if order > old {
            let need = (order - old) as usize;
            let mut gone = vec![];
            for &end in &[a, b] {
                if E::is_metal(self.mol.atom(end).el) {
                    continue;
                }
                let hs: Vec<usize> = self.mol.nbrs(end).into_iter().filter(|&w| self.mol.atom(w).el == 1 && self.mol.degree(w) == 1).collect();
                if hs.len() < need && !self.free_valence(end) {
                    return Err(format!("{} has no hydrogens to give up for a higher bond order", E::el(self.mol.atom(end).el).sym));
                }
                gone.extend(hs.into_iter().take(need));
            }
            self.mol.g[e].order = order;
            self.mol.remove_atoms(gone);
        } else {
            let give = (old - order) as usize;
            if order == 0 {
                self.mol.g.remove_edge(e);
            } else {
                self.mol.g[e].order = order;
            }
            for &end in &[a, b] {
                let el = self.mol.atom(end).el;
                if E::is_metal(el) || E::valences(el).is_empty() {
                    continue;
                }
                let dirs = open_directions(&self.mol, end, give);
                let p = self.mol.atom(end).pos;
                for d in dirs {
                    let mut h = Atom::new(1);
                    h.hcount = 0;
                    h.pos = add(p, scale(d, E::el(el).rcov + 0.31));
                    let j = self.mol.add_atom(h);
                    let _ = self.mol.add_bond(end, j, 1);
                }
            }
        }
        self.mol.stereo.clear();
        self.refresh();
        self.solver.wake();
        Ok(())
    }

    pub fn set_charge(&mut self, i: usize, q: i32) {
        if i < self.mol.n() {
            self.mol.atom_mut(i).charge = q.clamp(-4, 4) as i8;
            self.refresh();
            self.wake();
        }
    }

    pub fn set_isotope(&mut self, i: usize, mass_number: u32) {
        if i < self.mol.n() {
            self.mol.atom_mut(i).isotope = mass_number.min(400) as u16;
            self.refresh();
        }
    }

    // ---------------------------------------------------------------- direct manipulation

    pub fn drag_begin(&mut self, i: usize) {
        if !self.flat && i < self.mol.n() {
            self.solver.pinned[i] = true;
            self.solver.wake();
        }
    }

    pub fn drag_to(&mut self, i: usize, x: f64, y: f64, z: f64) {
        if i >= self.mol.n() {
            return;
        }
        if self.flat {
            self.sketch_move(i, x, y);
            return;
        }
        self.x[i * 3] = x;
        self.x[i * 3 + 1] = y;
        self.x[i * 3 + 2] = z;
        self.solver.wake();
    }

    /// Release a dragged atom; polyhedron slots are re-matched so a ligand dragged to a new
    /// site (cis to trans, axial to equatorial) stays there.
    pub fn drag_end(&mut self, i: usize) {
        if self.flat || i >= self.mol.n() {
            return;
        }
        self.sync();
        let pinned: Vec<bool> = self.solver.pinned.iter().enumerate().map(|(k, &p)| p && k != i).collect();
        self.centers = perceive(&self.mol);
        self.ff = ForceField::build(&self.mol, &self.centers);
        self.solver.pinned = pinned;
        self.solver.wake();
    }

    /// Grab a single bond for twisting. Returns the current dihedral in degrees.
    pub fn twist_begin(&mut self, a: usize, b: usize) -> Result<f64, String> {
        if self.flat {
            return Err("fold the molecule into 3D first".into());
        }
        if self.mol.order(a, b) != 1 {
            return Err("only single bonds rotate freely".into());
        }
        if self.mol.rings().iter().any(|r| r.contains(&a) && r.contains(&b)) {
            return Err("ring bonds cannot spin; try a ring flip".into());
        }
        let pick = |x: usize, other: usize| {
            self.mol.nbrs(x).into_iter().filter(|&w| w != other).max_by_key(|&w| (self.mol.atom(w).el, usize::MAX - w))
        };
        let (i, l) = match (pick(a, b), pick(b, a)) {
            (Some(i), Some(l)) => (i, l),
            _ => return Err("both ends of the bond need another substituent".into()),
        };
        let p = |q: usize| self.mol.atom(q).pos;
        let phi = dihedral(p(i), p(a), p(b), p(l));
        self.twist = Some(Twist { i, j: a, k: b, l, start: phi, target: phi });
        self.solver.wake();
        Ok(phi.to_degrees())
    }

    pub fn twist_set(&mut self, delta_rad: f64) {
        if let Some(t) = &mut self.twist {
            t.target = t.start + delta_rad;
            self.solver.wake();
        }
    }

    pub fn twist_end(&mut self) {
        if self.twist.take().is_some() {
            self.solver.wake();
        }
    }

    pub fn twist_angle(&self) -> f64 {
        match &self.twist {
            Some(t) => {
                let p = |q: usize| self.mol.atom(q).pos;
                dihedral(p(t.i), p(t.j), p(t.k), p(t.l)).to_degrees()
            }
            None => 0.0,
        }
    }

    /// Rigid-rotor energy scan about bond a-b: 72 samples (every 5 degrees of the reference
    /// dihedral, starting at -180), each relative to the lowest, in kcal/mol.
    pub fn torsion_profile(&mut self, a: usize, b: usize) -> Vec<f32> {
        if self.flat || self.mol.order(a, b) == 0 {
            return vec![];
        }
        let pick = |x: usize, other: usize| self.mol.nbrs(x).into_iter().filter(|&w| w != other).max_by_key(|&w| (self.mol.atom(w).el, usize::MAX - w));
        let (i, l) = match (pick(a, b), pick(b, a)) {
            (Some(i), Some(l)) => (i, l),
            _ => return vec![],
        };
        let side = self.mol.side_of(b, a);
        if side.contains(&a) {
            return vec![];
        }
        let p = |q: usize| self.mol.atom(q).pos;
        let phi0 = dihedral(p(i), p(a), p(b), p(l));
        let (pa, axis) = (p(a), unit(sub(p(b), p(a))));
        let keep = std::mem::take(&mut self.ff.restraints);
        let mut out = Vec::with_capacity(72);
        let mut x = self.x.clone();
        for s in 0..72 {
            let want = -PI + s as f64 * 2.0 * PI / 72.0;
            let rot = want - phi0;
            for &q in &side {
                let r = add(pa, rotate(sub(p(q), pa), axis, rot));
                x[q * 3] = r[0];
                x[q * 3 + 1] = r[1];
                x[q * 3 + 2] = r[2];
            }
            out.push(self.ff.energy(&x));
        }
        self.ff.restraints = keep;
        // the scan clobbers the cached term breakdown; restore it
        let xs = self.x.clone();
        self.ff.energy(&xs);
        let lo = out.iter().cloned().fold(f64::MAX, f64::min);
        out.into_iter().map(|e| (e - lo) as f32).collect()
    }

    /// Flip the ring through `atom` to its other pucker (chair to chair): every ring torsion
    /// is steered to its negative while the solver keeps all bonds intact.
    pub fn ring_flip(&mut self, atom: usize) -> Result<(), String> {
        if self.flat {
            return Err("fold the molecule into 3D first".into());
        }
        let rings = self.mol.rings();
        let ring = rings
            .iter()
            .filter(|r| r.contains(&atom) && r.len() >= 5 && r.iter().all(|&a| self.centers[a].geom == Geom::Tetrahedral))
            .min_by_key(|r| (r.len() as i32 - 6).abs())
            .ok_or_else(|| "pick an atom in a saturated ring of five or more".to_string())?
            .clone();
        let n = ring.len();
        self.flip.clear();
        for k in 0..n {
            let q: Vec<usize> = (0..4).map(|d| ring[(k + d) % n]).collect();
            let p = |a: usize| self.mol.atom(a).pos;
            let phi = dihedral(p(q[0]), p(q[1]), p(q[2]), p(q[3]));
            self.flip.push(DihRestraint { i: q[0] as u32, j: q[1] as u32, k: q[2] as u32, l: q[3] as u32, phi0: -phi, k_r: 16.0 });
        }
        self.flip_ttl = 1500;
        self.solver.wake();
        Ok(())
    }

    /// Curly arrow from a lone pair on `src` to the electrophile `dst`: the new bond forms,
    /// and if `dst` would exceed its octet a pi bond opens or the best leaving group departs.
    /// The solver animates the consequence (including Walden inversion). Returns a description.
    pub fn curly_arrow(&mut self, src: usize, dst: usize) -> Result<String, String> {
        if self.flat {
            return Err("fold the molecule into 3D first".into());
        }
        let n = self.mol.n();
        if src >= n || dst >= n || src == dst {
            return Err("draw the arrow between two different atoms".into());
        }
        let (se, de) = (E::el(self.mol.atom(src).el), E::el(self.mol.atom(dst).el));
        if vsepr::lone_pairs(&self.mol, src) == 0 {
            return Err(format!("{} has no lone pair to donate", se.sym));
        }
        let ni = crate::topology::graph::ni;
        let existing = self.mol.g.find_edge(ni(src), ni(dst));
        if let Some(e) = existing {
            if matches!(self.mol.g[e].order, 3 | AROMATIC) {
                return Err("that bond cannot take another pair".into());
            }
        }
        let d_atom = self.mol.atom(dst).clone();
        let bos_after = (self.mol.bos2(dst) / 2) as i32 + 1;
        let lp = vsepr::lone_pairs(&self.mol, dst) as i32;
        let others: Vec<usize> = self.mol.nbrs(dst).into_iter().filter(|&w| w != src).collect();
        let best_lg = others.iter().copied().max_by_key(|&w| leaving_score(&self.mol, w));
        let overflow = if d_atom.el == 1 {
            bos_after > 1
        } else if E::is_metal(d_atom.el) || E::valences(d_atom.el).is_empty() {
            false
        } else if de.period <= 2 {
            2 * bos_after + 2 * lp > 8
        } else {
            let first = E::valences(d_atom.el)[0] as i32 + d_atom.charge as i32;
            bos_after > first && best_lg.map(|w| leaving_score(&self.mol, w) >= 5).unwrap_or(false)
        };
        let pi_partner = others.iter().copied().filter(|&w| matches!(self.mol.order(dst, w), 2 | 3)).max_by(|&a, &b| {
            E::el(self.mol.atom(a).el).en.partial_cmp(&E::el(self.mol.atom(b).el).en).unwrap()
        });
        let mut what;
        if overflow {
            if let Some(y) = pi_partner {
                let e = self.mol.g.find_edge(ni(dst), ni(y)).unwrap();
                self.mol.g[e].order -= 1;
                self.mol.atom_mut(y).charge -= 1;
                what = format!(
                    "Addition: {}-{} bond formed, the {}-{} pi bond opened onto {}",
                    se.sym,
                    de.sym,
                    de.sym,
                    E::el(self.mol.atom(y).el).sym,
                    E::el(self.mol.atom(y).el).sym
                );
            } else {
                let lg = match best_lg {
                    Some(w) if d_atom.el == 1 || leaving_score(&self.mol, w) >= 1 => w,
                    _ => return Err(format!("{} is saturated and has no leaving group", de.sym)),
                };
                let lsym = E::el(self.mol.atom(lg).el).sym;
                // bring the nucleophile in from the back, opposite the leaving group
                let comps = self.mol.components();
                let cs = comps.iter().find(|c| c.contains(&src)).cloned().unwrap_or_default();
                if existing.is_none() && !cs.contains(&dst) {
                    let (pd, pl) = (self.mol.atom(dst).pos, self.mol.atom(lg).pos);
                    let away = unit(sub(pd, pl));
                    let goal = add(pd, scale(away, 2.6));
                    let ps = self.mol.atom(src).pos;
                    let mut cen = [0.0; 3];
                    let mut cnt = 0.0;
                    for &a in &cs {
                        if a != src {
                            cen = add(cen, self.mol.atom(a).pos);
                            cnt += 1.0;
                        }
                    }
                    let (axis, ang) = if cnt > 0.0 {
                        let v = unit(sub(scale(cen, 1.0 / cnt), ps));
                        let ax = cross(v, away);
                        if norm(ax) < 1e-6 {
                            (perp(v), if dot(v, away) > 0.0 { 0.0 } else { PI })
                        } else {
                            (unit(ax), dot(v, away).clamp(-1.0, 1.0).acos())
                        }
                    } else {
                        ([1.0, 0.0, 0.0], 0.0)
                    };
                    for &a in &cs {
                        let q = add(goal, rotate(sub(self.mol.atom(a).pos, ps), axis, ang));
                        self.mol.atom_mut(a).pos = q;
                    }
                }
                let e = self.mol.g.find_edge(ni(dst), ni(lg)).unwrap();
                self.mol.g.remove_edge(e);
                self.mol.atom_mut(lg).charge -= 1;
                what = if d_atom.el == 1 {
                    format!("Proton transfer: {}-H bond formed, H-{} bond broken", se.sym, lsym)
                } else {
                    format!("Substitution: {}-{} bond formed, {}-{} bond broken; {} leaves with the pair", se.sym, de.sym, de.sym, lsym, lsym)
                };
            }
        } else {
            self.mol.atom_mut(dst).charge -= 1;
            what = format!("Bond formed: {} donates a pair to {}", se.sym, de.sym);
        }
        match self.mol.g.find_edge(ni(src), ni(dst)) {
            Some(e) => {
                self.mol.g[e].order += 1;
                what.push_str(" (bond order raised)");
            }
            None => {
                self.mol.add_bond(src, dst, 1)?;
            }
        }
        self.mol.atom_mut(src).charge += 1;
        self.mol.stereo.clear();
        self.refresh();
        self.solver.wake();
        Ok(what)
    }

    // ---------------------------------------------------------------- analysis

    pub fn measure_distance(&self, a: usize, b: usize) -> f64 {
        dist(self.mol.atom(a).pos, self.mol.atom(b).pos)
    }
    pub fn measure_angle(&self, a: usize, b: usize, c: usize) -> f64 {
        angle(self.mol.atom(a).pos, self.mol.atom(b).pos, self.mol.atom(c).pos).to_degrees()
    }
    pub fn measure_dihedral(&self, a: usize, b: usize, c: usize, d: usize) -> f64 {
        dihedral(self.mol.atom(a).pos, self.mol.atom(b).pos, self.mol.atom(c).pos, self.mol.atom(d).pos).to_degrees()
    }

    pub fn point_group(&self) -> String {
        if self.flat || self.mol.n() == 0 {
            return "-".into();
        }
        let comps = self.mol.components();
        if comps.len() > 1 {
            return "several molecules".into();
        }
        inorganic::point_group(&self.mol.positions(), &self.el_buf)
    }

    /// Everything the inspector shows, as JSON.
    pub fn summary_json(&mut self) -> String {
        let n = self.mol.n();
        let heavy = (0..n).filter(|&i| self.mol.atom(i).el != 1).count();
        let mut s = format!(
            "{{\"flat\":{},\"atoms\":{},\"heavy\":{},\"bonds\":{},\"formula\":\"{}\",\"charge\":{},\"mw\":{:.3},\"components\":{},\"settled\":{}",
            self.flat,
            n,
            heavy,
            self.mol.g.edge_count(),
            self.mol.formula(),
            self.mol.net_charge(),
            self.mol.mol_weight(),
            self.mol.components().len(),
            self.solver.settled
        );
        if !self.flat && n > 0 {
            let q: Vec<f64> = self.charge_buf.iter().map(|&v| v as f64).collect();
            let d = organic::dipole(&self.mol, &q);
            let mag = norm(d);
            self.dipole_buf = [d[0] as f32, d[1] as f32, d[2] as f32, mag as f32];
            s.push_str(&format!(
                ",\"energy\":{:.3},\"fmax\":{:.3},\"terms\":[{:.3},{:.3},{:.3},{:.3},{:.3},{:.3}],\"dipole\":{:.3}",
                self.solver.energy,
                self.solver.fmax,
                self.ff.terms[0],
                self.ff.terms[1],
                self.ff.terms[2],
                self.ff.terms[3],
                self.ff.terms[4],
                self.ff.terms[5],
                mag
            ));
            s.push_str(",\"stereo\":[");
            for (k, (i, c)) in organic::stereocenters(&self.mol, &self.centers).into_iter().enumerate() {
                s.push_str(&format!("{}{{\"atom\":{},\"label\":\"{}\"}}", if k > 0 { "," } else { "" }, i, c));
            }
            s.push_str("],\"ez\":[");
            for (k, (a, b, c)) in organic::double_bond_stereo(&self.mol).into_iter().enumerate() {
                s.push_str(&format!("{}{{\"a\":{},\"b\":{},\"label\":\"{}\"}}", if k > 0 { "," } else { "" }, a, b, c));
            }
            s.push_str("],\"rings\":[");
            for (k, (r, label)) in organic::ring_report(&self.mol).into_iter().enumerate() {
                s.push_str(&format!("{}{{\"size\":{},\"atom\":{},\"label\":\"{}\"}}", if k > 0 { "," } else { "" }, r.len(), r[0], esc(&label)));
            }
            s.push_str("],\"metals\":[");
            let mut first = true;
            for i in 0..n {
                if let Some(c) = inorganic::coordination(&self.mol, &self.centers, i) {
                    if !first {
                        s.push(',');
                    }
                    first = false;
                    s.push_str(&format!(
                        "{{\"atom\":{},\"sym\":\"{}\",\"cn\":{},\"geometry\":\"{}\",\"oxidation\":{},\"d\":{},\"spin\":\"{}\",\"unpaired\":{},\"cfse\":{:.3},\"moment\":{:.2},\"levels\":[",
                        i,
                        E::el(self.mol.atom(i).el).sym,
                        c.cn,
                        c.geometry,
                        c.oxidation,
                        c.d,
                        c.spin,
                        c.unpaired,
                        c.cfse,
                        c.moment
                    ));
                    for (k, l) in c.levels.iter().enumerate() {
                        s.push_str(&format!("{}{{\"label\":\"{}\",\"e\":{},\"orbitals\":{},\"electrons\":{}}}", if k > 0 { "," } else { "" }, l.0, l.1, l.2, l.3));
                    }
                    s.push_str("]}");
                }
            }
            s.push(']');
        }
        s.push('}');
        s
    }

    pub fn atom_json(&self, i: usize) -> String {
        if i >= self.mol.n() {
            return "null".into();
        }
        let a = self.mol.atom(i);
        let e = E::el(a.el);
        let mut s = format!(
            "{{\"index\":{},\"z\":{},\"sym\":\"{}\",\"name\":\"{}\",\"charge\":{},\"isotope\":{},\"degree\":{},\"implicitH\":{},\"mass\":{:.3},\"en\":{}",
            i,
            a.el,
            e.sym,
            esc(e.name),
            a.charge,
            a.isotope,
            self.mol.degree(i),
            self.mol.implicit_h(i),
            crate::topology::custom::isotope_mass(a.el, a.isotope),
            e.en
        );
        if let Some(c) = self.centers.get(i) {
            s.push_str(&format!(
                ",\"geometry\":\"{}\",\"hybridisation\":\"{}\",\"lonePairs\":{},\"partial\":{:.3}",
                c.geom.name(self.mol.degree(i), c.lp),
                c.hybridisation(),
                vsepr::lone_pairs(&self.mol, i),
                self.charge_buf.get(i).copied().unwrap_or(0.0)
            ));
        }
        s.push('}');
        s
    }

    pub fn bond_json(&self, a: usize, b: usize) -> String {
        let o = self.mol.order(a, b);
        if o == 0 {
            return "null".into();
        }
        let ring = self.mol.rings().iter().any(|r| r.contains(&a) && r.contains(&b));
        let rot = o == 1 && !ring && self.mol.degree(a) > 1 && self.mol.degree(b) > 1;
        format!(
            "{{\"a\":{},\"b\":{},\"symA\":\"{}\",\"symB\":\"{}\",\"order\":{},\"length\":{:.3},\"ring\":{},\"rotatable\":{}}}",
            a,
            b,
            E::el(self.mol.atom(a).el).sym,
            E::el(self.mol.atom(b).el).sym,
            if o == AROMATIC { 1.5 } else { o as f64 },
            self.measure_distance(a, b),
            ring,
            rot
        )
    }

    // ---------------------------------------------------------------- fields

    pub fn field_density(&mut self, dim: usize) {
        self.grid = orbitals::density_field(&self.mol.positions(), &self.el_buf, dim.clamp(16, 72));
    }

    pub fn field_atomic(&mut self, atom: usize, n: u32, l: u32, m: i32, dim: usize) -> Result<String, String> {
        if atom >= self.mol.n() {
            return Err("no such atom".into());
        }
        let a = self.mol.atom(atom);
        let n = n.clamp(1, 7);
        let l = l.min(n - 1).min(3);
        let z = if a.el <= E::MAX_Z { a.el.max(1) } else { 6 };
        let zeff = orbitals::slater_zeff(z, n, l);
        self.grid = orbitals::atomic_orbital(a.pos, zeff, n, l, m, dim.clamp(16, 72));
        Ok(format!("{{\"label\":\"{}\",\"zeff\":{:.2},\"sym\":\"{}\"}}", orbitals::orbital_label(n, l, m), zeff, E::el(a.el).sym))
    }

    /// Pi molecular orbital relative to the frontier: 0 = HOMO, 1 = LUMO, -1 = HOMO-1 ...
    pub fn field_mo(&mut self, offset: i32, dim: usize) -> Result<String, String> {
        if self.flat {
            return Err("fold the molecule into 3D first".into());
        }
        let hk = orbitals::huckel(&self.mol, &self.centers).ok_or_else(|| "no pi system: Hueckel orbitals need double bonds or an aromatic ring".to_string())?;
        let idx = hk.homo as i32 + offset;
        if idx < 0 || idx >= hk.x.len() as i32 {
            return Err("no such orbital in this pi system".into());
        }
        self.grid = orbitals::mo_grid(&self.mol, &hk, idx as usize, dim.clamp(16, 72));
        let mut s = format!("{{\"index\":{},\"homo\":{},\"electrons\":{},\"energies\":[", idx, hk.homo, hk.electrons);
        for (k, x) in hk.x.iter().enumerate() {
            s.push_str(&format!("{}{:.4}", if k > 0 { "," } else { "" }, x));
        }
        s.push_str("]}");
        Ok(s)
    }

    pub fn lattice_build(&mut self, kind: &str, el_a: u16, el_b: u16, a: f64, nx: u32, ny: u32, nz: u32) -> Result<(), String> {
        let cell = inorganic::Cell::from_str(kind).ok_or_else(|| format!("unknown unit cell '{kind}'"))?;
        if !(a > 0.5 && a < 20.0) {
            return Err("lattice constant must be between 0.5 and 20 angstrom".into());
        }
        self.lattice = inorganic::build_lattice(cell, el_a, el_b, a, nx, ny, nz);
        Ok(())
    }

    // ---------------------------------------------------------------- lab overlay

    /// Freeze the current geometry as the reference for overlay comparison.
    pub fn set_reference(&mut self) {
        self.reference = Some((self.mol.positions(), self.solver.energy));
        self.compare_reference();
    }

    /// Use the geometry in a MOL file as the reference (it must be the same molecule, atom
    /// for atom). Its energy is evaluated with the current force field.
    pub fn set_reference_molfile(&mut self, text: &str) -> Result<(), String> {
        let (m, _) = parse_molfile(text)?;
        if m.n() != self.mol.n() || (0..m.n()).any(|i| m.atom(i).el != self.mol.atom(i).el) {
            return Err("the reference is a different molecule".into());
        }
        let pos = m.positions();
        let x: Vec<f64> = pos.iter().flatten().copied().collect();
        let keep = std::mem::take(&mut self.ff.restraints);
        let e = if self.flat { 0.0 } else { self.ff.energy(&x) };
        self.ff.restraints = keep;
        let now = self.x.clone();
        if !self.flat {
            self.ff.energy(&now);
        }
        self.reference = Some((pos, e));
        self.compare_reference();
        Ok(())
    }

    pub fn clear_reference(&mut self) {
        self.reference = None;
        self.ghost_buf.clear();
    }

    /// Best-fit the reference onto the current geometry. Returns (RMSD, energy difference),
    /// or (-1, 0) when there is nothing comparable.
    pub fn compare_reference(&mut self) -> (f64, f64) {
        match &self.reference {
            Some((r, e)) if r.len() == self.mol.n() && !r.is_empty() => {
                let (rmsd, aligned) = kabsch(r, &self.mol.positions());
                self.ghost_buf = aligned.into_iter().flatten().map(|v| v as f32).collect();
                (rmsd, self.solver.energy - e)
            }
            _ => {
                self.ghost_buf.clear();
                (-1.0, 0.0)
            }
        }
    }
}
