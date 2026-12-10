//! Organic chemistry perception: aromaticity, Cahn-Ingold-Prelog stereodescriptors (R/S, E/Z),
//! ring conformations and Gasteiger partial charges.

use crate::atlas::elements as E;
use crate::math::*;
use crate::mechanics::vsepr::{Center, Geom};
use crate::topology::custom::isotope_mass;
use crate::topology::graph::{Molecule, AROMATIC};
use std::cmp::Ordering;
use std::collections::HashSet;
use std::f64::consts::PI;

/// Mark Hueckel-aromatic rings drawn with alternating double bonds (4n+2 pi electrons in a
/// ring of sp2 atoms) so they fold to regular polygons.
pub fn perceive_aromaticity(mol: &mut Molecule) {
    let rings = mol.rings();
    if rings.is_empty() {
        return;
    }
    let mut ring_atom: HashSet<usize> = HashSet::new();
    for r in &rings {
        ring_atom.extend(r.iter().copied());
    }
    let mut marks: Vec<&Vec<usize>> = vec![];
    for r in &rings {
        if !(5..=7).contains(&r.len()) || r.iter().all(|&a| mol.atom(a).aromatic) {
            continue;
        }
        let mut pi = 0;
        let mut ok = true;
        for &a in r {
            let at = mol.atom(a);
            let nb = mol.nbrs(a);
            let ring_double = nb.iter().any(|&w| ring_atom.contains(&w) && matches!(mol.order(a, w), 2 | AROMATIC));
            let exo_double = nb.iter().any(|&w| !ring_atom.contains(&w) && mol.order(a, w) == 2);
            let triple_bond = nb.iter().any(|&w| mol.order(a, w) == 3);
            if triple_bond || E::is_metal(at.el) {
                ok = false;
            } else if ring_double {
                pi += 1;
            } else if exo_double {
                // carbonyl-type carbon: empty p orbital in the ring count
            } else {
                match (at.el, at.charge) {
                    (7, 0) | (15, 0) if nb.len() <= 3 => pi += 2,
                    (8, 0) | (16, 0) | (34, 0) if nb.len() == 2 => pi += 2,
                    (6, -1) => pi += 2,
                    (6, 1) | (5, 0) => {}
                    _ => ok = false,
                }
            }
            if !ok {
                break;
            }
        }
        if ok && matches!(pi, 2 | 6 | 10 | 14) {
            marks.push(r);
        }
    }
    let marks: Vec<Vec<usize>> = marks.into_iter().cloned().collect();
    for r in &marks {
        // freeze hydrogen counts on hetero atoms before their bonds change type
        for &a in r {
            if mol.atom(a).el != 6 && mol.atom(a).hcount < 0 {
                let h = mol.implicit_h(a);
                mol.atom_mut(a).hcount = h as i8;
            }
        }
    }
    for r in &marks {
        for k in 0..r.len() {
            let (a, b) = (r[k], r[(k + 1) % r.len()]);
            mol.atom_mut(a).aromatic = true;
            if let Some(e) = mol.g.find_edge(crate::topology::graph::ni(a), crate::topology::graph::ni(b)) {
                mol.g[e].order = AROMATIC;
            }
        }
    }
}

#[derive(Clone)]
struct Node {
    atom: usize,
    z: f64,
    mass: f64,
    dup: bool,
    path: Vec<usize>,
}

fn key(nodes: &[Node]) -> Vec<(f64, f64)> {
    let mut k: Vec<(f64, f64)> = nodes.iter().map(|n| (n.z, n.mass)).collect();
    k.sort_by(|a, b| b.partial_cmp(a).unwrap_or(Ordering::Equal));
    k
}

fn expand(mol: &Molecule, nodes: &[Node]) -> Vec<Node> {
    let mut out = vec![];
    for nd in nodes {
        if nd.dup {
            continue;
        }
        let a = nd.atom;
        let parent = nd.path.last().copied();
        // an aromatic atom carries one duplicate (one of its two ring bonds is "the" double bond)
        let arom_dup = mol.nbrs(a).into_iter().filter(|&w| mol.order(a, w) == AROMATIC).max_by_key(|&w| mol.atom(w).el);
        for w in mol.nbrs(a) {
            let at = mol.atom(w);
            let (z, mass) = (at.el as f64, isotope_mass(at.el, at.isotope));
            // multiple bonds duplicate the partner atom
            let extra = match mol.order(a, w) {
                2 => 1,
                3 => 2,
                AROMATIC if Some(w) == arom_dup => 1,
                _ => 0,
            };
            for _ in 0..extra {
                out.push(Node { atom: w, z, mass, dup: true, path: vec![] });
            }
            if Some(w) == parent {
                continue;
            }
            if nd.path.contains(&w) {
                // ring closure back onto the path: a duplicate with no branches
                out.push(Node { atom: w, z, mass, dup: true, path: vec![] });
                continue;
            }
            let mut path = nd.path.clone();
            path.push(a);
            out.push(Node { atom: w, z, mass, dup: false, path });
        }
    }
    out
}

/// CIP comparison of two substituents on `center`, sphere by sphere.
fn cip_cmp(mol: &Molecule, center: usize, a: usize, b: usize) -> Ordering {
    let start = |x: usize| {
        let at = mol.atom(x);
        vec![Node { atom: x, z: at.el as f64, mass: isotope_mass(at.el, at.isotope), dup: false, path: vec![center] }]
    };
    let (mut na, mut nb) = (start(a), start(b));
    for _ in 0..8 {
        let (ka, kb) = (key(&na), key(&nb));
        for i in 0..ka.len().max(kb.len()) {
            let x = ka.get(i).copied().unwrap_or((0.0, 0.0));
            let y = kb.get(i).copied().unwrap_or((0.0, 0.0));
            match x.partial_cmp(&y).unwrap_or(Ordering::Equal) {
                Ordering::Equal => {}
                o => return o,
            }
        }
        na = expand(mol, &na);
        nb = expand(mol, &nb);
        if na.is_empty() && nb.is_empty() {
            break;
        }
    }
    Ordering::Equal
}

/// Neighbours of `center` sorted from highest to lowest CIP priority, or None on a tie.
pub fn cip_order(mol: &Molecule, center: usize, nbrs: &[usize]) -> Option<Vec<usize>> {
    let mut v = nbrs.to_vec();
    v.sort_by(|&a, &b| cip_cmp(mol, center, b, a));
    for w in v.windows(2) {
        if cip_cmp(mol, center, w[0], w[1]) == Ordering::Equal {
            return None;
        }
    }
    Some(v)
}

/// R/S labels from the current 3D coordinates: (atom, 'R' | 'S').
pub fn stereocenters(mol: &Molecule, centers: &[Center]) -> Vec<(usize, char)> {
    let mut out = vec![];
    for i in 0..mol.n() {
        let c = &centers[i];
        if c.geom != Geom::Tetrahedral || c.metal || c.lp != 0 || mol.degree(i) != 4 {
            continue;
        }
        let nb = mol.nbrs(i);
        if nb.iter().filter(|&&w| mol.atom(w).el == 1 && mol.atom(w).isotope == 0).count() > 1 {
            continue;
        }
        if let Some(o) = cip_order(mol, i, &nb) {
            let p = mol.atom(i).pos;
            let v = triple(sub(mol.atom(o[0]).pos, p), sub(mol.atom(o[1]).pos, p), sub(mol.atom(o[2]).pos, p));
            if v.abs() > 0.05 {
                out.push((i, if v < 0.0 { 'R' } else { 'S' }));
            }
        }
    }
    out
}

/// E/Z labels for stereogenic double bonds: (atom a, atom b, 'E' | 'Z').
pub fn double_bond_stereo(mol: &Molecule) -> Vec<(usize, usize, char)> {
    let mut small_ring: HashSet<(usize, usize)> = HashSet::new();
    for r in mol.rings() {
        if r.len() < 8 {
            for k in 0..r.len() {
                let (a, b) = (r[k], r[(k + 1) % r.len()]);
                small_ring.insert((a.min(b), a.max(b)));
            }
        }
    }
    let mut out = vec![];
    for (a, b, o) in mol.bond_list() {
        if o != 2 || small_ring.contains(&(a.min(b), a.max(b))) {
            continue;
        }
        let top = |x: usize, other: usize| -> Option<usize> {
            let s: Vec<usize> = mol.nbrs(x).into_iter().filter(|&w| w != other).collect();
            match s.len() {
                1 => {
                    // one substituent plus a lone pair (imine, oxime) is still stereogenic
                    if matches!(mol.atom(x).el, 7 | 15) {
                        Some(s[0])
                    } else {
                        None
                    }
                }
                2 => cip_order(mol, x, &s).map(|v| v[0]),
                _ => None,
            }
        };
        if let (Some(ha), Some(hb)) = (top(a, b), top(b, a)) {
            let phi = dihedral(mol.atom(ha).pos, mol.atom(a).pos, mol.atom(b).pos, mol.atom(hb).pos);
            out.push((a, b, if phi.abs() < PI / 2.0 { 'Z' } else { 'E' }));
        }
    }
    out
}

/// Cremer-Pople puckering of a six-membered ring: (name, total puckering amplitude Q).
pub fn six_ring_conformation(pos: &[V3]) -> (&'static str, f64) {
    if pos.len() != 6 {
        return ("ring", 0.0);
    }
    let mut c = [0.0; 3];
    for p in pos {
        c = add(c, *p);
    }
    c = scale(c, 1.0 / 6.0);
    let r: Vec<V3> = pos.iter().map(|p| sub(*p, c)).collect();
    let (mut r1, mut r2) = ([0.0; 3], [0.0; 3]);
    for (j, v) in r.iter().enumerate() {
        let a = 2.0 * PI * j as f64 / 6.0;
        r1 = add(r1, scale(*v, a.sin()));
        r2 = add(r2, scale(*v, a.cos()));
    }
    let nrm = unit(cross(r1, r2));
    let z: Vec<f64> = r.iter().map(|v| dot(*v, nrm)).collect();
    let (mut qc, mut qs, mut q3) = (0.0, 0.0, 0.0);
    for (j, zj) in z.iter().enumerate() {
        let a = 4.0 * PI * j as f64 / 6.0;
        qc += zj * a.cos();
        qs -= zj * a.sin();
        q3 += if j % 2 == 0 { *zj } else { -*zj };
    }
    let k = (1.0f64 / 3.0).sqrt();
    let (qc, qs, q3) = (qc * k, qs * k, q3 / 6.0f64.sqrt());
    let q2 = (qc * qc + qs * qs).sqrt();
    let q = (q2 * q2 + q3 * q3).sqrt();
    if q < 0.12 {
        return ("planar", q);
    }
    let theta = q2.atan2(q3).to_degrees();
    let name = if !(30.0..=150.0).contains(&theta) {
        "chair"
    } else if (60.0..=120.0).contains(&theta) {
        // boat at phi = k*60 degrees, twist-boat halfway between
        let phi = qs.atan2(qc).to_degrees().rem_euclid(60.0);
        if (15.0..45.0).contains(&phi) {
            "twist-boat"
        } else {
            "boat"
        }
    } else {
        "half-chair"
    };
    (name, q)
}

/// (ring atoms in order, size, description) for every ring.
pub fn ring_report(mol: &Molecule) -> Vec<(Vec<usize>, String)> {
    mol.rings()
        .into_iter()
        .map(|r| {
            let aromatic = r.iter().all(|&a| mol.atom(a).aromatic);
            let label = if aromatic {
                "aromatic, planar".to_string()
            } else if r.len() == 6 {
                let pos: Vec<V3> = r.iter().map(|&a| mol.atom(a).pos).collect();
                let (name, q) = six_ring_conformation(&pos);
                format!("{name} (Q = {q:.2} A)")
            } else if r.len() == 5 {
                "envelope / twist".to_string()
            } else if r.len() == 3 {
                "planar, 60 degree angles".to_string()
            } else if r.len() == 4 {
                "puckered square".to_string()
            } else {
                "flexible".to_string()
            };
            (r, label)
        })
        .collect()
}

/// Gasteiger-Marsili partial charges (iterative equalisation of orbital electronegativity).
pub fn partial_charges(mol: &Molecule, centers: &[Center]) -> Vec<f64> {
    let n = mol.n();
    // (a, b, c) of chi(q) = a + b q + c q^2
    let params: Vec<(f64, f64, f64)> = (0..n)
        .map(|i| {
            let el = mol.atom(i).el;
            let sn = centers.get(i).map(|c| c.sn).unwrap_or(4);
            match (el, sn) {
                (1, _) => (7.17, 6.24, -0.56),
                (6, 2) => (10.39, 9.45, 0.73),
                (6, 3) => (8.79, 9.32, 1.51),
                (6, _) => (7.98, 9.18, 1.88),
                (7, 2) => (15.68, 11.70, -0.27),
                (7, 3) => (12.87, 11.15, 0.85),
                (7, _) => (11.54, 10.82, 1.36),
                (8, 0..=3) if mol.has_multiple_bond(i) => (17.07, 13.79, 0.47),
                (8, _) => (14.18, 12.92, 1.39),
                (9, _) => (14.66, 13.85, 2.31),
                (17, _) => (11.00, 9.69, 1.35),
                (35, _) => (10.08, 8.47, 1.16),
                (53, _) => (9.90, 7.96, 0.96),
                (16, _) => (10.14, 9.13, 1.38),
                (15, _) => (8.90, 8.24, 0.96),
                _ => {
                    let en = E::el(el).en;
                    let a = if en > 0.0 { 3.15 * en } else { 6.0 };
                    (a, 9.0, 1.2)
                }
            }
        })
        .collect();
    let mut q: Vec<f64> = (0..n).map(|i| mol.atom(i).charge as f64).collect();
    let bonds = mol.bond_list();
    let mut damp = 0.5;
    for _ in 0..6 {
        let chi: Vec<f64> = (0..n).map(|i| params[i].0 + params[i].1 * q[i] + params[i].2 * q[i] * q[i]).collect();
        let mut dq = vec![0.0; n];
        for &(a, b, _) in &bonds {
            // electrons flow to the more electronegative atom
            let (lo, hi) = if chi[a] <= chi[b] { (a, b) } else { (b, a) };
            let plus = if mol.atom(lo).el == 1 { 20.02 } else { params[lo].0 + params[lo].1 + params[lo].2 };
            let t = (chi[hi] - chi[lo]) / plus * damp;
            dq[lo] += t;
            dq[hi] -= t;
        }
        for i in 0..n {
            q[i] += dq[i];
        }
        damp *= 0.5;
    }
    q
}

/// Dipole moment vector in debye from point charges.
pub fn dipole(mol: &Molecule, q: &[f64]) -> V3 {
    let n = mol.n();
    if n == 0 {
        return [0.0; 3];
    }
    let mut c = [0.0; 3];
    for i in 0..n {
        c = add(c, mol.atom(i).pos);
    }
    c = scale(c, 1.0 / n as f64);
    let mut m = [0.0; 3];
    for i in 0..n {
        m = add(m, scale(sub(mol.atom(i).pos, c), q[i]));
    }
    scale(m, 4.803)
}
