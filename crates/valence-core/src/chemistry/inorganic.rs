//! Inorganic and materials chemistry: point-group detection, coordination spheres with
//! crystal-field d-orbital splitting, and crystal lattices built by translating a unit cell.

use crate::atlas::elements as E;
use crate::math::V3;
use crate::mechanics::vsepr::{d_count, oxidation_state, Center, Geom};
use crate::topology::graph::Molecule;
use nalgebra::{Matrix3, Rotation3, Unit, Vector3};
use std::f64::consts::PI;

const TOL: f64 = 0.16;

struct Sym {
    p: Vec<Vector3<f64>>,
    el: Vec<u16>,
}

impl Sym {
    fn ok(&self, m: &Matrix3<f64>) -> bool {
        'outer: for (i, p) in self.p.iter().enumerate() {
            let q = m * p;
            for (j, r) in self.p.iter().enumerate() {
                if self.el[i] == self.el[j] && (q - r).norm() < TOL {
                    continue 'outer;
                }
            }
            return false;
        }
        true
    }
    fn rot(&self, axis: &Vector3<f64>, n: u32) -> bool {
        let r = Rotation3::from_axis_angle(&Unit::new_normalize(*axis), 2.0 * PI / n as f64);
        self.ok(r.matrix())
    }
    fn mirror(&self, nrm: &Vector3<f64>) -> bool {
        let m = Matrix3::identity() - 2.0 * nrm * nrm.transpose();
        self.ok(&m)
    }
}

fn push_dir(list: &mut Vec<Vector3<f64>>, v: Vector3<f64>) {
    let l = v.norm();
    if l < 1e-4 {
        return;
    }
    let u = v / l;
    if !list.iter().any(|w| w.dot(&u).abs() > 0.9995) {
        list.push(u);
    }
}

/// Schoenflies point group of a set of atoms (e.g. "D6h", "C2v", "Td").
pub fn point_group(pos: &[V3], els: &[u16]) -> String {
    let n = pos.len();
    if n == 0 {
        return "-".into();
    }
    if n == 1 {
        return "Kh".into();
    }
    if n > 80 {
        return "C1 (not analysed above 80 atoms)".into();
    }
    let mut c = Vector3::zeros();
    for p in pos {
        c += Vector3::new(p[0], p[1], p[2]);
    }
    c /= n as f64;
    let s = Sym { p: pos.iter().map(|p| Vector3::new(p[0], p[1], p[2]) - c).collect(), el: els.to_vec() };
    let inversion = s.ok(&(-Matrix3::identity()));

    // linear molecules
    let far = s.p.iter().max_by(|a, b| a.norm().partial_cmp(&b.norm()).unwrap()).copied().unwrap();
    let axis = if far.norm() > 1e-6 { far.normalize() } else { Vector3::x() };
    if s.p.iter().all(|p| p.cross(&axis).norm() < TOL) {
        return if inversion { "D∞h".into() } else { "C∞v".into() };
    }

    // candidate axes: principal axes of inertia (the unique axis of any symmetric top), then
    // through atoms, through midpoints of like atoms, and normals of like pairs
    let mut cand: Vec<Vector3<f64>> = vec![];
    let mut inertia = Matrix3::zeros();
    for p in &s.p {
        inertia += Matrix3::identity() * p.norm_squared() - p * p.transpose();
    }
    let eig = nalgebra::SymmetricEigen::new(inertia);
    for k in 0..3 {
        push_dir(&mut cand, eig.eigenvectors.column(k).into_owned());
    }
    for i in 0..n {
        push_dir(&mut cand, s.p[i]);
        for j in (i + 1)..n {
            if s.el[i] != s.el[j] || (s.p[i].norm() - s.p[j].norm()).abs() > TOL {
                continue;
            }
            push_dir(&mut cand, s.p[i] + s.p[j]);
            push_dir(&mut cand, s.p[i].cross(&s.p[j]));
        }
    }
    let mut axes: Vec<(Vector3<f64>, u32)> = vec![];
    for a in &cand {
        for order in [6u32, 5, 4, 3, 2] {
            if s.rot(a, order) {
                axes.push((*a, order));
                break;
            }
        }
    }
    // a relaxed geometry is only symmetric to within the tolerance, so directions a few
    // degrees apart can both pass: keep one axis (the highest order) per direction
    axes.sort_by(|a, b| b.1.cmp(&a.1));
    let mut merged: Vec<(Vector3<f64>, u32)> = vec![];
    for a in axes {
        if !merged.iter().any(|m| m.0.dot(&a.0).abs() > 0.97) {
            merged.push(a);
        }
    }
    let axes = merged;
    // mirror planes
    let mut mcand: Vec<Vector3<f64>> = vec![];
    for a in &cand {
        push_dir(&mut mcand, *a);
    }
    for i in 0..n {
        for j in (i + 1)..n {
            if s.el[i] == s.el[j] {
                push_dir(&mut mcand, s.p[i] - s.p[j]);
            }
        }
    }
    if let Some((pa, _)) = axes.iter().max_by_key(|a| a.1) {
        for p in &s.p {
            push_dir(&mut mcand, pa.cross(p));
        }
    }
    let mut mirrors: Vec<Vector3<f64>> = vec![];
    for m in mcand.into_iter().filter(|m| s.mirror(m)) {
        if !mirrors.iter().any(|w| w.dot(&m).abs() > 0.97) {
            mirrors.push(m);
        }
    }

    let high = axes.iter().filter(|a| a.1 >= 3).count();
    if high >= 2 {
        if axes.iter().any(|a| a.1 == 5) {
            return if inversion { "Ih".into() } else { "I".into() };
        }
        if axes.iter().any(|a| a.1 == 4) {
            return if inversion { "Oh".into() } else { "O".into() };
        }
        return if inversion {
            "Th".into()
        } else if !mirrors.is_empty() {
            "Td".into()
        } else {
            "T".into()
        };
    }
    if let Some(&(pa, order)) = axes.iter().max_by_key(|a| a.1) {
        let perp_c2 = axes.iter().filter(|a| a.0.dot(&pa).abs() < 0.05).count() as u32;
        let sigma_h = mirrors.iter().any(|m| m.dot(&pa).abs() > 0.995);
        let sigma_v = mirrors.iter().filter(|m| m.dot(&pa).abs() < 0.05).count() as u32;
        if perp_c2 >= order {
            return if sigma_h {
                format!("D{order}h")
            } else if sigma_v >= order {
                format!("D{order}d")
            } else {
                format!("D{order}")
            };
        }
        if sigma_h {
            return format!("C{order}h");
        }
        if sigma_v >= order {
            return format!("C{order}v");
        }
        let r = Rotation3::from_axis_angle(&Unit::new_normalize(pa), PI / order as f64);
        let refl = Matrix3::identity() - 2.0 * pa * pa.transpose();
        if s.ok(&(refl * r.matrix())) {
            return format!("S{}", 2 * order);
        }
        return format!("C{order}");
    }
    if !mirrors.is_empty() {
        "Cs".into()
    } else if inversion {
        "Ci".into()
    } else {
        "C1".into()
    }
}

/// Crystal-field picture of one metal centre.
#[derive(Clone, Debug)]
pub struct Coordination {
    pub cn: usize,
    pub geometry: &'static str,
    pub oxidation: i32,
    pub d: i32,
    pub spin: &'static str,
    pub unpaired: u32,
    /// Crystal-field stabilisation energy in units of the octahedral splitting.
    pub cfse: f64,
    pub moment: f64,
    /// (label, energy in units of delta-o, orbitals in the level, electrons in the level)
    pub levels: Vec<(&'static str, f64, u32, u32)>,
}

fn field_strength(mol: &Molecule, j: usize) -> f64 {
    match mol.atom(j).el {
        6 => 3.0,
        15 => 2.5,
        7 => 2.0,
        8 => 1.0,
        16 => 0.8,
        9 => 0.9,
        17 => 0.6,
        35 => 0.5,
        53 => 0.4,
        _ => 1.0,
    }
}

pub fn coordination(mol: &Molecule, centers: &[Center], i: usize) -> Option<Coordination> {
    let z = mol.atom(i).el;
    if !E::is_transition(z) || E::is_f_block(z) {
        return None;
    }
    let c = &centers[i];
    let nb = mol.nbrs(i);
    let cn = nb.len();
    let ox = oxidation_state(mol, i);
    let d = d_count(mol, i);
    let mut levels: Vec<(&'static str, f64, u32)> = match c.geom {
        Geom::Octahedral => vec![("t2g", -0.4, 3), ("eg", 0.6, 2)],
        Geom::Tetrahedral => vec![("e", -0.267, 2), ("t2", 0.178, 3)],
        Geom::SquarePlanar => vec![("dxz, dyz", -0.514, 2), ("dz2", -0.428, 1), ("dxy", 0.228, 1), ("dx2-y2", 1.228, 1)],
        Geom::Tbp => vec![("dxz, dyz", -0.272, 2), ("dxy, dx2-y2", -0.082, 2), ("dz2", 0.707, 1)],
        Geom::Linear => vec![("dxy, dx2-y2", -0.628, 2), ("dxz, dyz", 0.114, 2), ("dz2", 1.028, 1)],
        Geom::Trigonal => vec![("dxz, dyz", -0.386, 2), ("dz2", -0.321, 1), ("dxy, dx2-y2", 0.546, 2)],
        _ => vec![("d", 0.0, 5)],
    };
    levels.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap());
    let strength = if cn > 0 { nb.iter().map(|&j| field_strength(mol, j)).sum::<f64>() / cn as f64 } else { 0.0 };
    let heavy = E::el(z).period >= 5;
    let low_spin = match c.geom {
        Geom::Tetrahedral => false,
        Geom::SquarePlanar => true,
        _ => heavy || strength >= if ox >= 3 { 1.8 } else { 2.4 },
    };
    let mut occ = vec![0u32; levels.len()];
    let mut left = d.max(0) as u32;
    if low_spin {
        for (k, l) in levels.iter().enumerate() {
            let take = left.min(2 * l.2);
            occ[k] = take;
            left -= take;
        }
    } else {
        for (k, l) in levels.iter().enumerate() {
            let take = left.min(l.2);
            occ[k] = take;
            left -= take;
        }
        for (k, l) in levels.iter().enumerate() {
            let take = left.min(l.2);
            occ[k] += take;
            left -= take;
        }
    }
    let unpaired: u32 = levels.iter().zip(&occ).map(|(l, &o)| if o <= l.2 { o } else { 2 * l.2 - o }).sum();
    let cfse: f64 = levels.iter().zip(&occ).map(|(l, &o)| l.1 * o as f64).sum();
    let ambiguous = matches!(c.geom, Geom::Octahedral) && (4..=7).contains(&d);
    Some(Coordination {
        cn,
        geometry: c.geom.name(cn, 0),
        oxidation: ox,
        d,
        spin: if !ambiguous && !matches!(c.geom, Geom::Tetrahedral | Geom::SquarePlanar) {
            "single configuration"
        } else if low_spin {
            "low spin"
        } else {
            "high spin"
        },
        unpaired,
        cfse,
        moment: ((unpaired * (unpaired + 2)) as f64).sqrt(),
        levels: levels.iter().zip(&occ).map(|(l, &o)| (l.0, l.1, l.2, o)).collect(),
    })
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Cell {
    SimpleCubic,
    Bcc,
    Fcc,
    Diamond,
    RockSalt,
    CaesiumChloride,
    ZincBlende,
}

impl Cell {
    pub fn from_str(s: &str) -> Option<Cell> {
        Some(match s {
            "sc" => Cell::SimpleCubic,
            "bcc" => Cell::Bcc,
            "fcc" => Cell::Fcc,
            "diamond" => Cell::Diamond,
            "nacl" => Cell::RockSalt,
            "cscl" => Cell::CaesiumChloride,
            "zns" => Cell::ZincBlende,
            _ => return None,
        })
    }
    /// Fractional coordinates of the basis and which of the two species sits there.
    fn basis(&self) -> Vec<([f64; 3], u8)> {
        let fcc = [[0.0, 0.0, 0.0], [0.5, 0.5, 0.0], [0.5, 0.0, 0.5], [0.0, 0.5, 0.5]];
        let shift = |d: [f64; 3], s: u8| fcc.iter().map(move |p| ([p[0] + d[0], p[1] + d[1], p[2] + d[2]], s));
        match self {
            Cell::SimpleCubic => vec![([0.0; 3], 0)],
            Cell::Bcc => vec![([0.0; 3], 0), ([0.5; 3], 0)],
            Cell::Fcc => shift([0.0; 3], 0).collect(),
            Cell::Diamond => shift([0.0; 3], 0).chain(shift([0.25; 3], 0)).collect(),
            Cell::RockSalt => shift([0.0; 3], 0).chain(shift([0.5, 0.0, 0.0], 1)).collect(),
            Cell::CaesiumChloride => vec![([0.0; 3], 0), ([0.5; 3], 1)],
            Cell::ZincBlende => shift([0.0; 3], 0).chain(shift([0.25; 3], 1)).collect(),
        }
    }
    /// (atoms per cell, coordination number, nearest-neighbour distance / a, packing fraction or 0)
    pub fn facts(&self) -> (u32, u32, f64, f64) {
        match self {
            Cell::SimpleCubic => (1, 6, 1.0, 0.5236),
            Cell::Bcc => (2, 8, 0.866_025, 0.6802),
            Cell::Fcc => (4, 12, 0.707_107, 0.7405),
            Cell::Diamond => (8, 4, 0.433_013, 0.3401),
            Cell::RockSalt => (8, 6, 0.5, 0.0),
            Cell::CaesiumChloride => (2, 8, 0.866_025, 0.0),
            Cell::ZincBlende => (8, 4, 0.433_013, 0.0),
        }
    }
}

#[derive(Clone, Default)]
pub struct Lattice {
    pub pos: Vec<f32>,
    pub el: Vec<u16>,
    /// index pairs of nearest neighbours
    pub bonds: Vec<u32>,
    pub info: String,
}

/// Build an nx * ny * nz block of unit cells by translating the basis along the lattice
/// vectors a1 = a*x, a2 = a*y, a3 = a*z; atoms on the far faces are included so the block
/// closes.
pub fn build_lattice(cell: Cell, el_a: u16, el_b: u16, a: f64, nx: u32, ny: u32, nz: u32) -> Lattice {
    let (nx, ny, nz) = (nx.clamp(1, 12), ny.clamp(1, 12), nz.clamp(1, 12));
    let a1 = Vector3::new(a, 0.0, 0.0);
    let a2 = Vector3::new(0.0, a, 0.0);
    let a3 = Vector3::new(0.0, 0.0, a);
    let basis = cell.basis();
    let lim = Vector3::new(nx as f64, ny as f64, nz as f64);
    let centre = (a1 * lim.x + a2 * lim.y + a3 * lim.z) * 0.5;
    let mut lat = Lattice::default();
    let mut pts: Vec<Vector3<f64>> = vec![];
    for i in 0..=nx {
        for j in 0..=ny {
            for k in 0..=nz {
                for (f, s) in &basis {
                    let frac = Vector3::new(i as f64 + f[0], j as f64 + f[1], k as f64 + f[2]);
                    if frac.x > lim.x + 1e-6 || frac.y > lim.y + 1e-6 || frac.z > lim.z + 1e-6 {
                        continue;
                    }
                    let p = a1 * frac.x + a2 * frac.y + a3 * frac.z - centre;
                    pts.push(p);
                    lat.pos.extend_from_slice(&[p.x as f32, p.y as f32, p.z as f32]);
                    lat.el.push(if *s == 0 { el_a } else { el_b });
                }
            }
        }
    }
    let (per_cell, cn, nn, pack) = cell.facts();
    let cut = nn * a * 1.05;
    if pts.len() <= 6000 {
        // spatial hash so neighbour search stays linear
        let cellsz = cut.max(1e-6);
        let mut grid: std::collections::HashMap<(i32, i32, i32), Vec<u32>> = Default::default();
        let keyf = |p: &Vector3<f64>| ((p.x / cellsz).floor() as i32, (p.y / cellsz).floor() as i32, (p.z / cellsz).floor() as i32);
        for (i, p) in pts.iter().enumerate() {
            grid.entry(keyf(p)).or_default().push(i as u32);
        }
        for (i, p) in pts.iter().enumerate() {
            let k = keyf(p);
            for dx in -1..=1 {
                for dy in -1..=1 {
                    for dz in -1..=1 {
                        if let Some(v) = grid.get(&(k.0 + dx, k.1 + dy, k.2 + dz)) {
                            for &j in v {
                                if (j as usize) > i && (pts[j as usize] - p).norm() < cut {
                                    lat.bonds.push(i as u32);
                                    lat.bonds.push(j);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    let two = matches!(cell, Cell::RockSalt | Cell::CaesiumChloride | Cell::ZincBlende);
    let mass = if two {
        per_cell as f64 / 2.0 * (E::el(el_a).mass + E::el(el_b).mass)
    } else {
        per_cell as f64 * E::el(el_a).mass
    };
    // g/cm^3: mass per cell (g/mol) / (N_A * a^3), with a in angstrom
    let density = mass / (0.602_214_076 * a * a * a);
    lat.info = format!(
        "{{\"atoms\":{},\"perCell\":{},\"coordination\":{},\"nearest\":{:.4},\"packing\":{:.4},\"density\":{:.3},\"cells\":{}}}",
        pts.len(),
        per_cell,
        cn,
        nn * a,
        pack,
        density,
        nx * ny * nz
    );
    lat
}
