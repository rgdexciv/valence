//! UFF-style molecular mechanics with analytic gradients.
//!
//! Terms: harmonic bond stretch, cosine-harmonic angle bend against each centre's ideal
//! polyhedron, cosine torsions, out-of-plane (triple-product) terms for planar centres and a
//! soft-core Lennard-Jones 12-6 for steric contact. Energies are kcal/mol, lengths angstrom.
//! It is a teaching force field: geometries and relative strain are meaningful, absolute
//! energies are estimates.

use crate::atlas::elements as E;
use crate::math::*;
use crate::mechanics::vsepr::{bond_length, ideal_angle, Center, Geom};
use crate::topology::graph::{order_value, Molecule, StereoSpec, AROMATIC, IMPLICIT_H};
use std::collections::HashSet;

#[derive(Clone, Debug)]
pub struct BondT {
    pub i: u32,
    pub j: u32,
    pub r0: f64,
    pub k: f64,
}
#[derive(Clone, Debug)]
pub struct AngleT {
    pub i: u32,
    pub j: u32,
    pub k: u32,
    pub c0: f64,
    pub kf: f64,
    pub linear: bool,
}
#[derive(Clone, Debug)]
pub struct TorsT {
    pub i: u32,
    pub j: u32,
    pub k: u32,
    pub l: u32,
    /// E = v/2 * (1 - s*cos(n*phi))
    pub v: f64,
    pub n: f64,
    pub s: f64,
}
#[derive(Clone, Debug)]
pub struct ImprT {
    pub c: u32,
    pub a: u32,
    pub b: u32,
    pub d: u32,
    /// E = k * (V - v0)^2 with V the triple product of the three unit bond vectors
    pub v0: f64,
    pub k: f64,
}
#[derive(Clone, Debug)]
pub struct PairT {
    pub i: u32,
    pub j: u32,
    pub x: f64,
    pub d: f64,
}
#[derive(Clone, Debug)]
pub struct DihRestraint {
    pub i: u32,
    pub j: u32,
    pub k: u32,
    pub l: u32,
    pub phi0: f64,
    pub k_r: f64,
}

pub const TERM_BOND: usize = 0;
pub const TERM_ANGLE: usize = 1;
pub const TERM_TORSION: usize = 2;
pub const TERM_PLANAR: usize = 3;
pub const TERM_VDW: usize = 4;
pub const TERM_RESTRAINT: usize = 5;

#[derive(Clone, Default)]
pub struct ForceField {
    pub bonds: Vec<BondT>,
    pub angles: Vec<AngleT>,
    pub torsions: Vec<TorsT>,
    pub impropers: Vec<ImprT>,
    /// Temporary handedness restraints used only while a fold settles.
    pub chirals: Vec<ImprT>,
    pub pairs: Vec<PairT>,
    pub restraints: Vec<DihRestraint>,
    pub terms: [f64; 6],
}

#[inline]
fn p3(x: &[f64], i: u32) -> V3 {
    let k = i as usize * 3;
    [x[k], x[k + 1], x[k + 2]]
}
#[inline]
fn acc(g: &mut [f64], i: u32, v: V3) {
    let k = i as usize * 3;
    g[k] += v[0];
    g[k + 1] += v[1];
    g[k + 2] += v[2];
}

/// d(phi)/d(x) for the four atoms of a dihedral, plus phi itself. None when it is undefined
/// (three atoms collinear).
fn dihedral_grad(pi: V3, pj: V3, pk: V3, pl: V3) -> Option<(f64, [V3; 4])> {
    let rij = sub(pi, pj);
    let rkj = sub(pk, pj);
    let rkl = sub(pk, pl);
    let m = cross(rij, rkj);
    let n = cross(rkj, rkl);
    let (m2, n2) = (dot(m, m), dot(n, n));
    let rkj2 = dot(rkj, rkj);
    if m2 < 1e-8 || n2 < 1e-8 || rkj2 < 1e-8 {
        return None;
    }
    let rkjn = rkj2.sqrt();
    let phi = (rkjn * dot(rij, n)).atan2(dot(m, n));
    let di = scale(m, rkjn / m2);
    let dl = scale(n, -rkjn / n2);
    let p = dot(rij, rkj) / rkj2;
    let q = dot(rkl, rkj) / rkj2;
    let dj = add(scale(di, p - 1.0), scale(dl, -q));
    let dk = add(scale(dl, q - 1.0), scale(di, -p));
    Some((phi, [di, dj, dk, dl]))
}

impl ForceField {
    /// Build every term from the graph and its perceived centres.
    pub fn build(mol: &Molecule, centers: &[Center]) -> ForceField {
        let n = mol.n();
        let mut ff = ForceField::default();
        let adj: Vec<Vec<usize>> = (0..n).map(|i| mol.nbrs(i)).collect();
        let rings = mol.rings();
        let small: Vec<&Vec<usize>> = rings.iter().filter(|r| r.len() <= 4).collect();
        let mut ring_bond: HashSet<(usize, usize)> = HashSet::new();
        for r in &rings {
            for k in 0..r.len() {
                let (a, b) = (r[k], r[(k + 1) % r.len()]);
                ring_bond.insert((a.min(b), a.max(b)));
            }
        }

        // bonds
        for (a, b, o) in mol.bond_list() {
            let mut ov = order_value(o);
            // a single bond from a conjugated planar nitrogen carries partial double character
            if o == 1 && (centers[a].planar_n || centers[b].planar_n) && centers[a].geom == Geom::Trigonal && centers[b].geom == Geom::Trigonal {
                ov = 1.3;
            }
            ff.bonds.push(BondT { i: a as u32, j: b as u32, r0: bond_length(mol, a, b, ov), k: 520.0 + 180.0 * (ov - 1.0) });
        }

        // angles
        for j in 0..n {
            let c = &centers[j];
            if matches!(c.geom, Geom::Single | Geom::Free) {
                continue;
            }
            let nb = &adj[j];
            for p in 0..nb.len() {
                for q in (p + 1)..nb.len() {
                    let (i, k) = (nb[p], nb[q]);
                    let mut th = ideal_angle(mol, c, i, k);
                    // planar ring atoms take the polygon's interior angle; a substituent
                    // splits what is left (126 degrees outside a five-membered ring)
                    if c.geom == Geom::Trigonal && !c.metal {
                        let mine: Vec<&Vec<usize>> = rings.iter().filter(|r| (5..=7).contains(&r.len()) && r.contains(&j)).collect();
                        let tau = 2.0 * std::f64::consts::PI;
                        if let Some(r) = mine.iter().find(|r| r.contains(&i) && r.contains(&k)) {
                            th = tau / 2.0 - tau / r.len() as f64;
                        } else if mine.len() == 1 && (mine[0].contains(&i) != mine[0].contains(&k)) {
                            let interior = tau / 2.0 - tau / mine[0].len() as f64;
                            th = (tau - interior) / 2.0;
                        }
                    }
                    for r in &small {
                        if r.contains(&i) && r.contains(&j) && r.contains(&k) {
                            th = if r.len() == 3 { 60.0_f64 } else { 90.0_f64 }.to_radians();
                        }
                    }
                    let kth = if c.metal { 70.0 } else { 95.0 };
                    if th > 3.05 {
                        ff.angles.push(AngleT { i: i as u32, j: j as u32, k: k as u32, c0: -1.0, kf: kth, linear: true });
                    } else {
                        let s = th.sin().max(0.3);
                        ff.angles.push(AngleT { i: i as u32, j: j as u32, k: k as u32, c0: th.cos(), kf: kth / (s * s), linear: false });
                    }
                }
            }
        }

        // torsions
        for (j, k, o) in mol.bond_list() {
            let (cj, ck) = (&centers[j], &centers[k]);
            if cj.metal || ck.metal || adj[j].len() < 2 || adj[k].len() < 2 {
                continue;
            }
            let in_tiny_ring = small.iter().any(|r| r.len() == 3 && r.contains(&j) && r.contains(&k));
            if in_tiny_ring {
                continue;
            }
            let (v, nn, s) = match (cj.geom, ck.geom) {
                (Geom::Trigonal, Geom::Trigonal) => {
                    let v = match o {
                        2 => 40.0,
                        AROMATIC => 24.0,
                        _ => {
                            if cj.planar_n || ck.planar_n {
                                14.0
                            } else if ring_bond.contains(&(j.min(k), j.max(k))) {
                                8.0
                            } else {
                                5.0
                            }
                        }
                    };
                    (v, 2.0, 1.0)
                }
                (Geom::Tetrahedral, Geom::Tetrahedral) => {
                    let hetero = |c: &Center| c.lp > 0;
                    (if hetero(cj) || hetero(ck) { 1.2 } else { 2.0 }, 3.0, -1.0)
                }
                _ => continue,
            };
            let li: Vec<usize> = adj[j].iter().copied().filter(|&a| a != k).collect();
            let ll: Vec<usize> = adj[k].iter().copied().filter(|&a| a != j).collect();
            let cnt = (li.len() * ll.len()) as f64;
            for &i in &li {
                for &l in &ll {
                    if i == l {
                        continue;
                    }
                    ff.torsions.push(TorsT { i: i as u32, j: j as u32, k: k as u32, l: l as u32, v: v / cnt, n: nn, s });
                }
            }
        }

        // planarity of three-coordinate trigonal centres
        for c in 0..n {
            if centers[c].geom == Geom::Trigonal && adj[c].len() == 3 && !centers[c].metal {
                let carbonyl = adj[c].iter().any(|&w| mol.order(c, w) == 2 && mol.atom(w).el == 8);
                ff.impropers.push(ImprT {
                    c: c as u32,
                    a: adj[c][0] as u32,
                    b: adj[c][1] as u32,
                    d: adj[c][2] as u32,
                    v0: 0.0,
                    k: if carbonyl { 45.0 } else { 28.0 },
                });
            }
        }

        // non-bonded pairs: skip 1-2 and 1-3, halve 1-4
        let mut excl: HashSet<(usize, usize)> = HashSet::new();
        let mut one4: HashSet<(usize, usize)> = HashSet::new();
        let key = |a: usize, b: usize| (a.min(b), a.max(b));
        for a in 0..n {
            for &b in &adj[a] {
                excl.insert(key(a, b));
                for &c in &adj[b] {
                    if c == a {
                        continue;
                    }
                    // ligands around a "free" high-coordination centre still repel each other
                    if centers[b].geom != Geom::Free {
                        excl.insert(key(a, c));
                    }
                    for &d in &adj[c] {
                        if d != b && d != a {
                            one4.insert(key(a, d));
                        }
                    }
                }
            }
        }
        let params: Vec<(f64, f64)> = (0..n).map(|i| E::vdw_params(mol.atom(i).el)).collect();
        for a in 0..n {
            for b in (a + 1)..n {
                if excl.contains(&(a, b)) {
                    continue;
                }
                let x = (params[a].0 * params[b].0).sqrt();
                let mut d = (params[a].1 * params[b].1).sqrt();
                if one4.contains(&(a, b)) {
                    d *= 0.5;
                }
                ff.pairs.push(PairT { i: a as u32, j: b as u32, x, d });
            }
        }
        ff
    }

    /// Add temporary handedness restraints for stereocentres read from SMILES.
    pub fn set_chirals(&mut self, specs: &[StereoSpec], n: usize) {
        self.chirals.clear();
        for s in specs {
            if s.center as usize >= n || s.nbrs.iter().any(|&x| x == IMPLICIT_H || x as usize >= n) {
                continue;
            }
            self.chirals.push(ImprT { c: s.center, a: s.nbrs[1], b: s.nbrs[2], d: s.nbrs[3], v0: 0.77 * s.sign as f64, k: 18.0 });
        }
    }

    /// Total energy; `g` receives dE/dx (it is cleared first).
    pub fn energy_grad(&mut self, x: &[f64], g: &mut [f64]) -> f64 {
        for v in g.iter_mut() {
            *v = 0.0;
        }
        let mut t = [0.0f64; 6];

        for b in &self.bonds {
            let d = sub(p3(x, b.i), p3(x, b.j));
            let r = norm(d).max(1e-9);
            let dr = r - b.r0;
            t[TERM_BOND] += 0.5 * b.k * dr * dr;
            let f = scale(d, b.k * dr / r);
            acc(g, b.i, f);
            acc(g, b.j, scale(f, -1.0));
        }

        for a in &self.angles {
            let u = sub(p3(x, a.i), p3(x, a.j));
            let v = sub(p3(x, a.k), p3(x, a.j));
            let (lu, lv) = (norm(u).max(1e-9), norm(v).max(1e-9));
            let c = (dot(u, v) / (lu * lv)).clamp(-1.0, 1.0);
            let de = if a.linear {
                t[TERM_ANGLE] += a.kf * (1.0 + c);
                a.kf
            } else {
                let dc = c - a.c0;
                t[TERM_ANGLE] += 0.5 * a.kf * dc * dc;
                a.kf * dc
            };
            let du = sub(scale(v, 1.0 / (lu * lv)), scale(u, c / (lu * lu)));
            let dv = sub(scale(u, 1.0 / (lu * lv)), scale(v, c / (lv * lv)));
            acc(g, a.i, scale(du, de));
            acc(g, a.k, scale(dv, de));
            acc(g, a.j, scale(add(du, dv), -de));
        }

        for q in &self.torsions {
            if let Some((phi, d)) = dihedral_grad(p3(x, q.i), p3(x, q.j), p3(x, q.k), p3(x, q.l)) {
                t[TERM_TORSION] += 0.5 * q.v * (1.0 - q.s * (q.n * phi).cos());
                let de = 0.5 * q.v * q.s * q.n * (q.n * phi).sin();
                acc(g, q.i, scale(d[0], de));
                acc(g, q.j, scale(d[1], de));
                acc(g, q.k, scale(d[2], de));
                acc(g, q.l, scale(d[3], de));
            }
        }

        for r in &self.restraints {
            if let Some((phi, d)) = dihedral_grad(p3(x, r.i), p3(x, r.j), p3(x, r.k), p3(x, r.l)) {
                t[TERM_RESTRAINT] += r.k_r * (1.0 - (phi - r.phi0).cos());
                let de = r.k_r * (phi - r.phi0).sin();
                acc(g, r.i, scale(d[0], de));
                acc(g, r.j, scale(d[1], de));
                acc(g, r.k, scale(d[2], de));
                acc(g, r.l, scale(d[3], de));
            }
        }

        for (list, term) in [(&self.impropers, TERM_PLANAR), (&self.chirals, TERM_RESTRAINT)] {
            for m in list.iter() {
                let pc = p3(x, m.c);
                let (ra, rb, rd) = (sub(p3(x, m.a), pc), sub(p3(x, m.b), pc), sub(p3(x, m.d), pc));
                let (la, lb, ld) = (norm(ra).max(1e-9), norm(rb).max(1e-9), norm(rd).max(1e-9));
                let (ua, ub, ud) = (scale(ra, 1.0 / la), scale(rb, 1.0 / lb), scale(rd, 1.0 / ld));
                let v = triple(ua, ub, ud);
                let dv = v - m.v0;
                t[term] += m.k * dv * dv;
                let de = 2.0 * m.k * dv;
                let proj = |u: V3, w: V3, l: f64| scale(sub(w, scale(u, dot(u, w))), de / l);
                let ga = proj(ua, cross(ub, ud), la);
                let gb = proj(ub, cross(ud, ua), lb);
                let gd = proj(ud, cross(ua, ub), ld);
                acc(g, m.a, ga);
                acc(g, m.b, gb);
                acc(g, m.d, gd);
                acc(g, m.c, scale(add(add(ga, gb), gd), -1.0));
            }
        }

        const SOFT: f64 = 0.6;
        // (1/0.6)^6
        const S6C: f64 = 21.433_470_507_544_58;
        for p in &self.pairs {
            let d = sub(p3(x, p.i), p3(x, p.j));
            let r2 = dot(d, d);
            if r2 > 100.0 {
                continue;
            }
            let r = r2.sqrt().max(1e-6);
            let rc = SOFT * p.x;
            let (e, de) = if r >= rc {
                let s = p.x / r;
                let s6 = s.powi(6);
                (p.d * (s6 * s6 - 2.0 * s6), 12.0 * p.d / r * (s6 - s6 * s6))
            } else {
                // inside the core the wall becomes a straight ramp so overlaps stay finite
                let ec = p.d * (S6C * S6C - 2.0 * S6C);
                let dec = 12.0 * p.d / rc * (S6C - S6C * S6C);
                (ec + dec * (r - rc), dec)
            };
            t[TERM_VDW] += e;
            let f = scale(d, de / r);
            acc(g, p.i, f);
            acc(g, p.j, scale(f, -1.0));
        }

        self.terms = t;
        t.iter().sum()
    }

    pub fn energy(&mut self, x: &[f64]) -> f64 {
        let mut g = vec![0.0; x.len()];
        self.energy_grad(x, &mut g)
    }
}
