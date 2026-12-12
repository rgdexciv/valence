//! VSEPR perception and the 2D-to-3D folding kernel.
//!
//! Every atom gets a geometry from its steric number (sigma bonds + lone pairs); metals get
//! one from their coordination number and d-electron count. Each neighbour is assigned a slot
//! on the ideal polyhedron, which is what lets the force field hold a square plane, a
//! trigonal bipyramid or an octahedron instead of relaxing everything to a tetrahedron.

use crate::atlas::elements as E;
use crate::math::*;
use crate::topology::graph::{Atom, Molecule, AROMATIC, IMPLICIT_H};
use std::collections::VecDeque;
use std::f64::consts::PI;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Geom {
    /// 0 or 1 neighbour: nothing to arrange.
    Single,
    Linear,
    Trigonal,
    Tetrahedral,
    SquarePlanar,
    Tbp,
    Octahedral,
    Pbp,
    /// More than seven electron domains: ligands simply repel each other.
    Free,
}

impl Geom {
    pub fn name(&self, deg: usize, lp: u8) -> &'static str {
        match (self, deg, lp) {
            (Geom::Single, _, _) => "terminal",
            (Geom::Linear, _, _) => "linear",
            (Geom::Trigonal, 3, _) => "trigonal planar",
            (Geom::Trigonal, _, _) => "bent",
            (Geom::Tetrahedral, 4, _) => "tetrahedral",
            (Geom::Tetrahedral, 3, _) => "trigonal pyramidal",
            (Geom::Tetrahedral, _, _) => "bent",
            (Geom::SquarePlanar, _, _) => "square planar",
            (Geom::Tbp, 5, _) => "trigonal bipyramidal",
            (Geom::Tbp, 4, _) => "see-saw",
            (Geom::Tbp, 3, _) => "T-shaped",
            (Geom::Tbp, _, _) => "linear",
            (Geom::Octahedral, 6, _) => "octahedral",
            (Geom::Octahedral, 5, _) => "square pyramidal",
            (Geom::Octahedral, 4, _) => "square planar",
            (Geom::Octahedral, _, _) => "octahedral (partial)",
            (Geom::Pbp, _, _) => "pentagonal bipyramidal",
            (Geom::Free, _, _) => "high coordination",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Center {
    pub geom: Geom,
    pub sn: u8,
    pub lp: u8,
    pub metal: bool,
    /// Nitrogen flattened by conjugation (amide, aniline, pyrrole).
    pub planar_n: bool,
    /// (neighbour atom, slot on the ideal polyhedron)
    pub slots: Vec<(u32, u8)>,
}

impl Center {
    pub fn hybridisation(&self) -> &'static str {
        if self.metal {
            return "d-block";
        }
        match self.sn {
            0 | 1 => "s",
            2 => "sp",
            3 => "sp2",
            4 => "sp3",
            5 => "sp3d",
            6 => "sp3d2",
            _ => "sp3d3",
        }
    }
    pub fn slot_of(&self, nbr: usize) -> Option<u8> {
        self.slots.iter().find(|s| s.0 as usize == nbr).map(|s| s.1)
    }
}

const S3: f64 = 0.866_025_403_784_438_6;
const T: f64 = 0.577_350_269_189_625_8;

/// Unit vectors of the ideal polyhedron for a geometry.
pub fn template(g: Geom) -> Vec<V3> {
    match g {
        Geom::Linear => vec![[0.0, 0.0, 1.0], [0.0, 0.0, -1.0]],
        Geom::Trigonal => vec![[1.0, 0.0, 0.0], [-0.5, S3, 0.0], [-0.5, -S3, 0.0]],
        Geom::Tetrahedral => vec![[T, T, T], [T, -T, -T], [-T, T, -T], [-T, -T, T]],
        Geom::SquarePlanar => vec![[1.0, 0.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, -1.0, 0.0]],
        Geom::Tbp => vec![[0.0, 0.0, 1.0], [0.0, 0.0, -1.0], [1.0, 0.0, 0.0], [-0.5, S3, 0.0], [-0.5, -S3, 0.0]],
        Geom::Octahedral => vec![
            [1.0, 0.0, 0.0],
            [-1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.0, -1.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.0, 0.0, -1.0],
        ],
        Geom::Pbp => {
            let mut v = vec![[0.0, 0.0, 1.0], [0.0, 0.0, -1.0]];
            for k in 0..5 {
                let a = 2.0 * PI * k as f64 / 5.0;
                v.push([a.cos(), a.sin(), 0.0]);
            }
            v
        }
        _ => vec![],
    }
}

/// Polyhedron slots left for ligands once lone pairs have taken their preferred sites
/// (equatorial in a trigonal bipyramid, mutually trans in an octahedron).
pub fn ligand_slots(g: Geom, lp: u8) -> Vec<u8> {
    let n = template(g).len() as u8;
    let mut all: Vec<u8> = (0..n).collect();
    let take: Vec<u8> = match g {
        Geom::Tbp => vec![4, 3, 2],
        Geom::Octahedral => vec![5, 4, 3, 2],
        Geom::Pbp => vec![6, 5, 4, 3, 2],
        _ => (0..n).rev().collect(),
    };
    for s in take.into_iter().take(lp as usize) {
        all.retain(|&x| x != s);
    }
    all
}

/// Lone pairs on a main-group atom from simple electron bookkeeping (0 for metals).
pub fn lone_pairs(mol: &Molecule, i: usize) -> u32 {
    let a = mol.atom(i);
    if E::is_metal(a.el) || a.el == 0 {
        return 0;
    }
    let ve = E::valence_electrons(a.el) - a.charge as i32;
    let bos = ((mol.bos2(i) + 1) / 2) as i32 + mol.implicit_h(i) as i32;
    ((ve - bos) / 2).max(0) as u32
}

fn conj_neighbor(mol: &Molecule, i: usize) -> bool {
    mol.nbrs(i).into_iter().any(|j| {
        mol.atom(j).aromatic
            || mol.nbrs(j).into_iter().any(|k| k != i && matches!(mol.order(j, k), 2 | 3 | AROMATIC))
    })
}

/// Formal oxidation state of a metal centre: anionic (X-type) ligands count their bond order,
/// dative (L-type) ligands count zero.
pub fn oxidation_state(mol: &Molecule, i: usize) -> i32 {
    let mut ox = mol.atom(i).charge as i32;
    for j in mol.nbrs(i) {
        let a = mol.atom(j);
        if E::is_metal(a.el) {
            continue;
        }
        let o = match mol.order(i, j) {
            2 => 2,
            3 => 3,
            _ => 1,
        };
        // carbonyl / isocyanide carbon donates its lone pair
        let carbonyl = a.el == 6 && mol.nbrs(j).into_iter().any(|k| k != i && mol.order(j, k) == 3 && mol.atom(k).el == 8);
        if carbonyl {
            continue;
        }
        let vals = E::valences(a.el);
        let bos = (mol.bos2(j) / 2) as i32;
        let q = a.charge as i32;
        let cap = vals.first().map(|&v| {
            v as i32
                + match E::el(a.el).group {
                    13 => -q,
                    14 => -q.abs(),
                    _ => q,
                }
        });
        match cap {
            Some(c) if bos > c => {} // more bonds than its valence: a dative donor
            _ => ox += o,
        }
    }
    ox
}

pub fn d_count(mol: &Molecule, i: usize) -> i32 {
    let z = mol.atom(i).el;
    if !E::is_transition(z) || E::is_f_block(z) {
        return -1;
    }
    (E::el(z).group as i32 - oxidation_state(mol, i)).clamp(0, 10)
}

fn square_planar(mol: &Molecule, i: usize) -> bool {
    let z = mol.atom(i).el;
    if z == 46 || z == 78 {
        return true;
    }
    let d = d_count(mol, i);
    match (z, d) {
        (28, 8) => mol.nbrs(i).into_iter().filter(|&j| matches!(mol.atom(j).el, 6 | 15)).count() >= 2,
        (29, 9) => true,
        (_, 8) => matches!(z, 45 | 77 | 79 | 47),
        _ => false,
    }
}

/// Geometry, steric number, lone pairs, is-metal for atom `i` as if `extra` more single-bonded
/// substituents were attached.
pub fn classify(mol: &Molecule, i: usize, extra: usize) -> (Geom, u8, u8, bool, bool) {
    let a = mol.atom(i);
    let deg = mol.degree(i) + extra;
    if E::is_metal(a.el) {
        let g = match deg {
            0 | 1 => Geom::Single,
            2 => Geom::Linear,
            3 => Geom::Trigonal,
            4 => {
                if square_planar(mol, i) {
                    Geom::SquarePlanar
                } else {
                    Geom::Tetrahedral
                }
            }
            5 => Geom::Tbp,
            6 => Geom::Octahedral,
            7 => Geom::Pbp,
            _ => Geom::Free,
        };
        return (g, deg as u8, 0, true, false);
    }
    if deg <= 1 {
        return (Geom::Single, deg as u8, 0, false, false);
    }
    if a.aromatic {
        return (Geom::Trigonal, 3, 3u8.saturating_sub(deg as u8), false, false);
    }
    let ve = E::valence_electrons(a.el) - a.charge as i32;
    let bos = (mol.bos2(i) / 2) as i32 + extra as i32;
    let mut lp = ((ve - bos) / 2).max(0) as usize;
    let mut sn = deg + lp;
    let mut planar_n = false;
    if a.el == 7 && sn == 4 && lp == 1 && deg == 3 && conj_neighbor(mol, i) {
        sn = 3;
        lp = 0;
        planar_n = true;
    }
    let g = match sn {
        2 => Geom::Linear,
        3 => Geom::Trigonal,
        4 => Geom::Tetrahedral,
        5 => Geom::Tbp,
        6 => Geom::Octahedral,
        7 => Geom::Pbp,
        _ => Geom::Free,
    };
    (g, sn as u8, lp as u8, false, planar_n)
}

fn heap_permute(k: usize, a: &mut Vec<u8>, f: &mut dyn FnMut(&[u8])) {
    if k <= 1 {
        f(a);
        return;
    }
    for i in 0..k {
        heap_permute(k - 1, a, f);
        if k % 2 == 0 {
            a.swap(i, k - 1);
        } else {
            a.swap(0, k - 1);
        }
    }
}

/// Match the current neighbour directions to polyhedron slots (rotation-invariant: only the
/// set of pairwise angles is compared).
fn assign_slots(dirs: &[V3], avail: &[u8], templ: &[V3]) -> Vec<u8> {
    let n = dirs.len();
    let mut pick: Vec<u8> = avail.iter().copied().take(n).collect();
    while pick.len() < n {
        pick.push(*avail.last().unwrap_or(&0));
    }
    if n < 2 || n > 7 || templ.is_empty() {
        return pick;
    }
    let ang = |a: V3, b: V3| dot(a, b).clamp(-1.0, 1.0).acos();
    let mut cur = vec![0.0; n * n];
    let mut degenerate = true;
    for p in 0..n {
        for q in 0..n {
            cur[p * n + q] = ang(dirs[p], dirs[q]);
            if p != q && cur[p * n + q] > 1e-3 {
                degenerate = false;
            }
        }
    }
    if degenerate {
        return pick;
    }
    let mut best = pick.clone();
    let mut best_cost = f64::MAX;
    let mut work = pick.clone();
    heap_permute(n, &mut work, &mut |perm: &[u8]| {
        let mut c = 0.0;
        for p in 0..n {
            for q in (p + 1)..n {
                let t = ang(templ[perm[p] as usize], templ[perm[q] as usize]);
                let d = cur[p * n + q] - t;
                c += d * d;
            }
        }
        if c < best_cost - 1e-12 {
            best_cost = c;
            best = perm.to_vec();
        }
    });
    best
}

pub fn perceive(mol: &Molecule) -> Vec<Center> {
    (0..mol.n())
        .map(|i| {
            let (geom, sn, lp, metal, planar_n) = classify(mol, i, 0);
            let nb = mol.nbrs(i);
            let slots = if matches!(geom, Geom::Single | Geom::Free) {
                vec![]
            } else {
                let templ = template(geom);
                let avail = ligand_slots(geom, lp);
                let equivalent = matches!(geom, Geom::Linear | Geom::Trigonal | Geom::Tetrahedral);
                let pi = mol.atom(i).pos;
                let assigned = if equivalent {
                    avail.iter().copied().cycle().take(nb.len()).collect::<Vec<u8>>()
                } else {
                    let dirs: Vec<V3> = nb.iter().map(|&j| unit(sub(mol.atom(j).pos, pi))).collect();
                    assign_slots(&dirs, &avail, &templ)
                };
                nb.iter().zip(assigned).map(|(&j, s)| (j as u32, s)).collect()
            };
            Center { geom, sn, lp, metal, planar_n, slots }
        })
        .collect()
}

/// Ideal bond angle (radians) i-j-k at centre j, before small-ring overrides.
pub fn ideal_angle(mol: &Molecule, c: &Center, i: usize, k: usize) -> f64 {
    let templ = template(c.geom);
    let (si, sk) = match (c.slot_of(i), c.slot_of(k)) {
        (Some(a), Some(b)) if a != b => (a as usize, b as usize),
        _ => return 109.47_f64.to_radians(),
    };
    let base = dot(templ[si], templ[sk]).clamp(-1.0, 1.0).acos();
    if c.metal {
        return base;
    }
    match (c.geom, c.lp) {
        (Geom::Tetrahedral, lp) if lp > 0 => {
            // lone pairs squeeze bond angles; heavier substituents open them back up
            let heavy = [i, k].iter().filter(|&&a| mol.atom(a).el != 1).count() as f64;
            (109.47 - 2.5 * lp as f64 + 3.5 * heavy).to_radians()
        }
        (Geom::Trigonal, 1) => 118.0_f64.to_radians(),
        _ => base,
    }
}

fn ref_perp(mol: &Molecule, i: usize, j: usize, e: V3) -> V3 {
    let pj = mol.atom(j).pos;
    for k in mol.nbrs(j) {
        if k == i {
            continue;
        }
        let r = unit(sub(mol.atom(k).pos, pj));
        let p = sub(r, scale(e, dot(r, e)));
        if norm(p) > 0.1 {
            return unit(p);
        }
    }
    perp(e)
}

fn fibonacci(n: usize) -> Vec<V3> {
    let g = PI * (3.0 - 5.0_f64.sqrt());
    (0..n)
        .map(|k| {
            let y = 1.0 - 2.0 * (k as f64 + 0.5) / n as f64;
            let r = (1.0 - y * y).sqrt();
            let t = g * k as f64;
            [r * t.cos(), y, r * t.sin()]
        })
        .collect()
}

/// Directions (unit vectors from atom `i`) for `count` new substituents, chosen so the atom
/// ends up on its ideal polyhedron and new groups start out staggered against the neighbours.
pub fn open_directions(mol: &Molecule, i: usize, count: usize) -> Vec<V3> {
    if count == 0 {
        return vec![];
    }
    let (geom, _sn, lp, _metal, _pn) = classify(mol, i, count);
    let pi = mol.atom(i).pos;
    let nb = mol.nbrs(i);
    let ex: Vec<V3> = nb.iter().map(|&j| unit(sub(mol.atom(j).pos, pi))).collect();
    let mut out: Vec<V3> = Vec::with_capacity(count);
    if ex.is_empty() {
        let templ = template(geom);
        for s in ligand_slots(geom, lp) {
            if out.len() < count {
                out.push(templ[s as usize]);
            }
        }
    } else {
        match (geom, ex.len()) {
            (Geom::Linear, 1) => out.push(scale(ex[0], -1.0)),
            (Geom::Trigonal, 1) => {
                let p = ref_perp(mol, i, nb[0], ex[0]);
                out.push(add(scale(ex[0], -0.5), scale(p, -S3)));
                out.push(add(scale(ex[0], -0.5), scale(p, S3)));
            }
            (Geom::Trigonal, 2) => {
                let s = add(ex[0], ex[1]);
                out.push(if norm(s) > 0.2 { unit(scale(s, -1.0)) } else { perp(ex[0]) });
            }
            (Geom::Tetrahedral, 1) => {
                let p = ref_perp(mol, i, nb[0], ex[0]);
                let (c, s) = (-1.0 / 3.0, (8.0_f64 / 9.0).sqrt());
                for k in 0..3 {
                    let q = rotate(p, ex[0], PI + k as f64 * 2.0 * PI / 3.0);
                    out.push(add(scale(ex[0], c), scale(q, s)));
                }
            }
            (Geom::Tetrahedral, 2) => {
                let b = add(ex[0], ex[1]);
                let n = cross(ex[0], ex[1]);
                if norm(b) < 0.2 || norm(n) < 1e-6 {
                    let p = perp(ex[0]);
                    out.push(p);
                    out.push(cross(ex[0], p));
                } else {
                    let (b, n) = (unit(scale(b, -1.0)), unit(n));
                    out.push(add(scale(b, T), scale(n, 0.816_496_580_927_726)));
                    out.push(add(scale(b, T), scale(n, -0.816_496_580_927_726)));
                }
            }
            (Geom::Tetrahedral, 3) => {
                let s = add(add(ex[0], ex[1]), ex[2]);
                if norm(s) > 0.35 {
                    out.push(unit(scale(s, -1.0)));
                } else {
                    out.push(unit(cross(sub(ex[1], ex[0]), sub(ex[2], ex[0]))));
                }
            }
            _ => {}
        }
    }
    out.truncate(count);
    if out.len() < count {
        // generic fill: repeatedly take the direction farthest from everything already there
        let cand = fibonacci(360);
        while out.len() < count {
            let mut best = cand[0];
            let mut best_score = f64::MAX;
            for &c in &cand {
                let mut worst = -1.0_f64;
                for &e in ex.iter().chain(out.iter()) {
                    worst = worst.max(dot(c, e));
                }
                if worst < best_score {
                    best_score = worst;
                    best = c;
                }
            }
            out.push(best);
        }
    }
    out
}

/// Covalent radius, with carbon shrinking as its s-character grows.
pub fn cov_radius(mol: &Molecule, i: usize) -> f64 {
    let a = mol.atom(i);
    if a.el == 6 {
        if a.aromatic {
            return 0.73;
        }
        let mult = mol.nbrs(i).into_iter().map(|j| mol.order(i, j)).max().unwrap_or(1);
        return match mult {
            3 => 0.69,
            2 | AROMATIC => 0.73,
            _ => {
                // two double bonds (allene, CO2) is sp as well
                if mol.bos2(i) >= 8 && mol.degree(i) == 2 {
                    0.69
                } else {
                    0.76
                }
            }
        };
    }
    E::el(a.el).rcov
}

/// Reference bond length in angstrom (sum of covalent radii with the UFF bond-order shortening).
pub fn bond_length(mol: &Molecule, a: usize, b: usize, order: f64) -> f64 {
    let r = cov_radius(mol, a) + cov_radius(mol, b);
    r - 0.1332 * r * order.max(1.0).ln()
}

/// Lift the flat sketch into a 3D starting point: keep x,y, pucker saturated rings in an
/// alternating pattern (the chair seed) and jitter everything slightly off the plane so no
/// atom sits on a symmetric saddle.
pub fn seed_from_flat(mol: &mut Molecule) {
    let n = mol.n();
    let rings = mol.rings();
    let mut in_ring = vec![false; n];
    let mut ring_adj: Vec<Vec<usize>> = vec![vec![]; n];
    for r in &rings {
        for k in 0..r.len() {
            let (a, b) = (r[k], r[(k + 1) % r.len()]);
            in_ring[a] = true;
            if !ring_adj[a].contains(&b) {
                ring_adj[a].push(b);
                ring_adj[b].push(a);
            }
        }
    }
    let sp3: Vec<bool> = (0..n).map(|i| !mol.atom(i).aromatic && !mol.has_multiple_bond(i) && !E::is_metal(mol.atom(i).el)).collect();
    let mut z = vec![0.0; n];
    let mut col = vec![0i8; n];
    for s in 0..n {
        if !in_ring[s] || !sp3[s] || col[s] != 0 {
            continue;
        }
        col[s] = 1;
        let mut q = VecDeque::from([s]);
        while let Some(u) = q.pop_front() {
            for &w in &ring_adj[u] {
                if sp3[w] && col[w] == 0 {
                    col[w] = -col[u];
                    q.push_back(w);
                }
            }
        }
    }
    // A saturated atom drawn with four coplanar neighbours must leave the plane to become
    // tetrahedral, and a flat cross is a saddle point: pre-pucker alternate neighbours.
    let mut bump = vec![0.0; n];
    for i in 0..n {
        if !sp3[i] {
            continue;
        }
        let nb = mol.nbrs(i);
        if nb.len() != 4 || classify(mol, i, mol.implicit_h(i) as usize).0 != Geom::Tetrahedral {
            continue;
        }
        let f = mol.atom(i).flat;
        let mut around: Vec<(f64, usize)> = nb
            .iter()
            .map(|&w| {
                let g = mol.atom(w).flat;
                ((g[1] - f[1]).atan2(g[0] - f[0]), w)
            })
            .collect();
        around.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        let exo: Vec<usize> = around.iter().map(|a| a.1).filter(|&w| !ring_adj[i].contains(&w)).collect();
        if exo.len() == 4 {
            for (k, &w) in exo.iter().enumerate() {
                bump[w] += if k % 2 == 0 { 0.5 } else { -0.5 };
            }
        } else if exo.len() == 2 {
            // ring atom carrying two substituents: one above, one below the ring
            bump[exo[0]] += 0.6;
            bump[exo[1]] -= 0.6;
        }
    }
    for i in 0..n {
        let jitter = (((i as u64).wrapping_mul(2_654_435_761) % 1000) as f64 / 1000.0 - 0.5) * 0.08;
        z[i] = col[i] as f64 * 0.22 + jitter + bump[i];
        let f = mol.atom(i).flat;
        mol.atom_mut(i).pos = [f[0], f[1], z[i]];
    }
}

/// Turn implicit hydrogens into real atoms placed on each parent's ideal polyhedron.
/// Returns the number added.
pub fn add_hydrogens(mol: &mut Molecule) -> usize {
    let n0 = mol.n();
    let mut added = 0;
    for i in 0..n0 {
        let h = mol.implicit_h(i) as usize;
        if h == 0 {
            continue;
        }
        let dirs = open_directions(mol, i, h);
        let len = cov_radius(mol, i) + 0.31;
        let (pi, flat) = (mol.atom(i).pos, mol.atom(i).flat);
        let mut first = None;
        for d in dirs {
            let mut a = Atom::new(1);
            a.hcount = 0;
            a.pos = add(pi, scale(d, len));
            a.flat = flat;
            let j = mol.add_atom(a);
            let _ = mol.add_bond(i, j, 1);
            first.get_or_insert(j);
            added += 1;
        }
        if let Some(j) = first {
            for s in mol.stereo.iter_mut() {
                if s.center as usize == i {
                    for x in s.nbrs.iter_mut() {
                        if *x == IMPLICIT_H {
                            *x = j as u32;
                        }
                    }
                }
            }
        }
    }
    for i in 0..mol.n() {
        mol.atom_mut(i).hcount = 0;
    }
    added
}

/// Nudge the 3D seed so every stereocentre read from SMILES starts on the right side.
pub fn enforce_stereo_seeds(mol: &mut Molecule) {
    let specs = mol.stereo.clone();
    for s in specs {
        let c = s.center as usize;
        if c >= mol.n() || s.nbrs.iter().any(|&x| x == IMPLICIT_H || x as usize >= mol.n()) {
            continue;
        }
        let pc = mol.atom(c).pos;
        let vol = |m: &Molecule| {
            triple(
                sub(m.atom(s.nbrs[1] as usize).pos, pc),
                sub(m.atom(s.nbrs[2] as usize).pos, pc),
                sub(m.atom(s.nbrs[3] as usize).pos, pc),
            )
        };
        if vol(mol) * s.sign as f64 > 0.05 {
            continue;
        }
        // prefer moving a hydrogen, then any terminal atom, then the last neighbour
        let nb: Vec<usize> = s.nbrs.iter().map(|&x| x as usize).collect();
        let pick = nb
            .iter()
            .copied()
            .find(|&j| mol.atom(j).el == 1)
            .or_else(|| nb.iter().copied().find(|&j| mol.degree(j) == 1))
            .unwrap_or(nb[3]);
        let p = mol.atom(pick).pos;
        let mirrored = [p[0], p[1], 2.0 * pc[2] - p[2]];
        mol.atom_mut(pick).pos = mirrored;
        if vol(mol) * s.sign as f64 > 0.05 {
            continue;
        }
        for dz in [0.8, -0.8] {
            mol.atom_mut(pick).pos = [p[0], p[1], pc[2] + dz];
            if vol(mol) * s.sign as f64 > 0.05 {
                break;
            }
        }
    }
}
