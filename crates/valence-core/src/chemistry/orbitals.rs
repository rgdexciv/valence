//! Scalar fields for the GPU raymarcher: hydrogen-like atomic orbitals (Slater effective
//! charge), Hueckel pi molecular orbitals, and a Gaussian electron-density cloud. Each field
//! is sampled on a cubic grid and handed to JavaScript as a Float32Array view.

use crate::atlas::elements as E;
use crate::math::*;
use crate::mechanics::vsepr::{Center, Geom};
use crate::topology::graph::{Molecule, AROMATIC};
use nalgebra::{DMatrix, SymmetricEigen};

const A0: f64 = 0.529_177;

/// RGBA float grid. Orbitals: r = positive lobe, g = negative lobe. Density: rgb = colour
/// weighted by density, a = density.
#[derive(Clone, Default)]
pub struct Grid {
    pub dim: usize,
    pub origin: V3,
    pub size: f64,
    pub data: Vec<f32>,
}

impl Grid {
    fn new(dim: usize, center: V3, size: f64) -> Grid {
        Grid { dim, origin: [center[0] - size / 2.0, center[1] - size / 2.0, center[2] - size / 2.0], size, data: vec![0.0; dim * dim * dim * 4] }
    }
    #[inline]
    fn point(&self, i: usize, j: usize, k: usize) -> V3 {
        let h = self.size / (self.dim as f64 - 1.0);
        [self.origin[0] + i as f64 * h, self.origin[1] + j as f64 * h, self.origin[2] + k as f64 * h]
    }
    fn fill_signed(&mut self, f: impl Fn(V3) -> f64) {
        let d = self.dim;
        let mut vals = vec![0.0f64; d * d * d];
        let mut mx = 0.0f64;
        for k in 0..d {
            for j in 0..d {
                for i in 0..d {
                    let v = f(self.point(i, j, k));
                    vals[(k * d + j) * d + i] = v;
                    mx = mx.max(v.abs());
                }
            }
        }
        let s = if mx > 1e-12 { 1.0 / mx } else { 0.0 };
        for (n, v) in vals.iter().enumerate() {
            let v = v * s;
            self.data[n * 4] = v.max(0.0) as f32;
            self.data[n * 4 + 1] = (-v).max(0.0) as f32;
            self.data[n * 4 + 2] = 0.0;
            self.data[n * 4 + 3] = v.abs() as f32;
        }
    }
}

/// Slater's rules: effective nuclear charge felt by an electron in shell (n, l) of element z.
pub fn slater_zeff(z: u16, n: u32, l: u32) -> f64 {
    const ORDER: [(u32, u32); 16] = [
        (1, 0), (2, 0), (2, 1), (3, 0), (3, 1), (4, 0), (3, 2), (4, 1), (5, 0), (4, 2), (5, 1), (6, 0), (4, 3), (5, 2), (6, 1), (7, 0),
    ];
    let n = n.max(1);
    let mut left = z as i32;
    let mut occ: Vec<(u32, u32, i32)> = vec![];
    for (nn, ll) in ORDER {
        if left <= 0 {
            break;
        }
        let cap = 2 * (2 * ll as i32 + 1);
        let take = left.min(cap);
        occ.push((nn, ll, take));
        left -= take;
    }
    let mut shield = 0.0;
    let sp = l <= 1;
    for &(nn, ll, cnt) in &occ {
        let cnt = cnt as f64;
        let same_group = if sp { nn == n && ll <= 1 } else { nn == n && ll == l };
        if same_group {
            let others = (cnt - if nn == n && ll == l { 1.0 } else { 0.0 }).max(0.0);
            shield += others * if n == 1 { 0.30 } else { 0.35 };
        } else if sp {
            if nn == n - 1 {
                shield += cnt * 0.85;
            } else if nn < n - 1 {
                shield += cnt;
            } else if nn == n && ll >= 2 {
                // d/f electrons of the same shell do not shield s/p
            }
        } else if nn < n || (nn == n && ll < l) {
            shield += cnt;
        }
    }
    (z as f64 - shield).max(1.0)
}

fn laguerre(k: u32, alpha: f64, x: f64) -> f64 {
    if k == 0 {
        return 1.0;
    }
    let (mut l0, mut l1) = (1.0, 1.0 + alpha - x);
    for m in 1..k {
        let m = m as f64;
        let l2 = ((2.0 * m + 1.0 + alpha - x) * l1 - (m + alpha) * l0) / (m + 1.0);
        l0 = l1;
        l1 = l2;
    }
    l1
}

/// Real spherical harmonic (unnormalised, cartesian form) on the unit vector u.
fn ylm(l: u32, m: i32, u: V3) -> f64 {
    let (x, y, z) = (u[0], u[1], u[2]);
    match (l, m) {
        (0, _) => 1.0,
        (1, -1) => y,
        (1, 0) => z,
        (1, _) => x,
        (2, -2) => x * y * 2.0,
        (2, -1) => y * z * 2.0,
        (2, 0) => 3.0 * z * z - 1.0,
        (2, 1) => x * z * 2.0,
        (2, _) => x * x - y * y,
        (3, -3) => y * (3.0 * x * x - y * y),
        (3, -2) => x * y * z * 4.0,
        (3, -1) => y * (5.0 * z * z - 1.0),
        (3, 0) => z * (5.0 * z * z - 3.0),
        (3, 1) => x * (5.0 * z * z - 1.0),
        (3, 2) => z * (x * x - y * y) * 2.0,
        (3, _) => x * (x * x - 3.0 * y * y),
        _ => 0.0,
    }
}

pub fn orbital_label(n: u32, l: u32, m: i32) -> String {
    let sub = match (l, m) {
        (0, _) => "s".to_string(),
        (1, -1) => "py".into(),
        (1, 0) => "pz".into(),
        (1, _) => "px".into(),
        (2, -2) => "dxy".into(),
        (2, -1) => "dyz".into(),
        (2, 0) => "dz2".into(),
        (2, 1) => "dxz".into(),
        (2, _) => "dx2-y2".into(),
        (3, -3) => "fy(3x2-y2)".into(),
        (3, -2) => "fxyz".into(),
        (3, -1) => "fyz2".into(),
        (3, 0) => "fz3".into(),
        (3, 1) => "fxz2".into(),
        (3, 2) => "fz(x2-y2)".into(),
        _ => "fx(x2-3y2)".into(),
    };
    format!("{n}{sub}")
}

/// Hydrogen-like orbital psi(n, l, m) centred on `center`.
pub fn atomic_orbital(center: V3, zeff: f64, n: u32, l: u32, m: i32, dim: usize) -> Grid {
    let n = n.clamp(1, 7);
    let l = l.min(n - 1).min(3);
    let scale_len = n as f64 * A0 / zeff;
    // most of the density sits inside ~ n * (n + 2) scale lengths
    let half = (scale_len * (2.0 * n as f64 + 6.0)).clamp(1.2, 9.0);
    let mut g = Grid::new(dim, center, 2.0 * half);
    g.fill_signed(|p| {
        let d = sub(p, center);
        let r = norm(d);
        let rho = 2.0 * r / scale_len;
        let radial = rho.powi(l as i32) * (-rho / 2.0).exp() * laguerre(n - l - 1, 2.0 * l as f64 + 1.0, rho);
        let u = if r > 1e-9 { scale(d, 1.0 / r) } else { [0.0, 0.0, 1.0] };
        radial * ylm(l, m, u)
    });
    g
}

/// Electron-density stand-in: one Gaussian per atom sized by its van der Waals radius.
/// The 0.06 level of the result is the van der Waals surface.
pub fn density_field(pos: &[V3], els: &[u16], dim: usize) -> Grid {
    if pos.is_empty() {
        return Grid::default();
    }
    let (mut lo, mut hi) = ([f64::MAX; 3], [f64::MIN; 3]);
    for p in pos {
        for c in 0..3 {
            lo[c] = lo[c].min(p[c]);
            hi[c] = hi[c].max(p[c]);
        }
    }
    let center = scale(add(lo, hi), 0.5);
    let size = (0..3).map(|c| hi[c] - lo[c]).fold(0.0, f64::max) + 6.0;
    let mut g = Grid::new(dim, center, size);
    let h = size / (dim as f64 - 1.0);
    for (p, &z) in pos.iter().zip(els) {
        let e = E::el(z);
        let sigma = e.rvdw * 0.42;
        let reach = sigma * 3.2;
        let col = [((e.color >> 16) & 255) as f32 / 255.0, ((e.color >> 8) & 255) as f32 / 255.0, (e.color & 255) as f32 / 255.0];
        let idx = |v: f64, o: f64| (v - o) / h;
        let (i0, i1) = (idx(p[0] - reach, g.origin[0]).floor().max(0.0) as usize, (idx(p[0] + reach, g.origin[0]).ceil() as usize).min(dim - 1));
        let (j0, j1) = (idx(p[1] - reach, g.origin[1]).floor().max(0.0) as usize, (idx(p[1] + reach, g.origin[1]).ceil() as usize).min(dim - 1));
        let (k0, k1) = (idx(p[2] - reach, g.origin[2]).floor().max(0.0) as usize, (idx(p[2] + reach, g.origin[2]).ceil() as usize).min(dim - 1));
        for k in k0..=k1 {
            for j in j0..=j1 {
                for i in i0..=i1 {
                    let q = g.point(i, j, k);
                    let d2 = dot(sub(q, *p), sub(q, *p));
                    let w = (-d2 / (2.0 * sigma * sigma)).exp() as f32;
                    let n = ((k * dim + j) * dim + i) * 4;
                    g.data[n] += col[0] * w;
                    g.data[n + 1] += col[1] * w;
                    g.data[n + 2] += col[2] * w;
                    g.data[n + 3] += w;
                }
            }
        }
    }
    g
}

#[derive(Clone)]
pub struct Huckel {
    /// atom index of each basis p orbital
    pub atoms: Vec<usize>,
    /// orbital energies as x in E = alpha + x*beta, most bonding first
    pub x: Vec<f64>,
    /// coeff[(basis, orbital)]
    pub coeff: DMatrix<f64>,
    pub electrons: usize,
    pub homo: usize,
    pub normals: Vec<V3>,
}

/// Hueckel molecular orbitals of the pi system. None when the molecule has no pi bonds.
pub fn huckel(mol: &Molecule, centers: &[Center]) -> Option<Huckel> {
    let n = mol.n();
    let mut atoms = vec![];
    let mut electrons = 0i32;
    let mut h = vec![];
    for i in 0..n {
        let a = mol.atom(i);
        if E::is_metal(a.el) {
            continue;
        }
        let multiple = mol.nbrs(i).into_iter().any(|w| matches!(mol.order(i, w), 2 | 3 | AROMATIC));
        let donor = !multiple && (centers[i].planar_n || (a.aromatic && matches!(a.el, 7 | 8 | 16)));
        // a lone-pair atom in an aromatic ring that has no double bond of its own (pyrrole N, furan O)
        let ring_donor = a.aromatic && matches!(a.el, 8 | 16) || (a.aromatic && a.el == 7 && mol.degree(i) == 3);
        if !(multiple || donor || a.aromatic) {
            continue;
        }
        let two = donor || ring_donor;
        let hx = match (a.el, two) {
            (7, false) => 0.5,
            (7, true) => 1.5,
            (8, false) => 1.0,
            (8, true) => 2.0,
            (16, _) => 1.0,
            _ => 0.0,
        };
        atoms.push(i);
        h.push(hx);
        electrons += if two { 2 } else { 1 } - a.charge as i32;
    }
    if atoms.len() < 2 {
        return None;
    }
    let m = atoms.len();
    let mut mat = DMatrix::<f64>::zeros(m, m);
    for p in 0..m {
        mat[(p, p)] = h[p];
        for q in (p + 1)..m {
            if mol.order(atoms[p], atoms[q]) != 0 {
                mat[(p, q)] = 1.0;
                mat[(q, p)] = 1.0;
            }
        }
    }
    let eig = SymmetricEigen::new(mat);
    let mut idx: Vec<usize> = (0..m).collect();
    idx.sort_by(|&a, &b| eig.eigenvalues[b].partial_cmp(&eig.eigenvalues[a]).unwrap());
    let x: Vec<f64> = idx.iter().map(|&k| eig.eigenvalues[k]).collect();
    let mut coeff = DMatrix::<f64>::zeros(m, m);
    for (o, &k) in idx.iter().enumerate() {
        for p in 0..m {
            coeff[(p, o)] = eig.eigenvectors[(p, k)];
        }
    }
    let electrons = electrons.clamp(0, 2 * m as i32) as usize;
    let homo = ((electrons + 1) / 2).max(1) - 1;
    // p-orbital axes: the local plane normal, made consistent across each pi system
    let mut normals: Vec<V3> = atoms
        .iter()
        .map(|&i| {
            let nb = mol.nbrs(i);
            let p = mol.atom(i).pos;
            if nb.len() >= 2 && centers[i].geom != Geom::Linear {
                unit(cross(sub(mol.atom(nb[0]).pos, p), sub(mol.atom(nb[1]).pos, p)))
            } else {
                [0.0; 3]
            }
        })
        .collect();
    for p in 0..m {
        if norm(normals[p]) < 0.5 {
            let from = (0..m).find(|&q| mol.order(atoms[p], atoms[q]) != 0 && norm(normals[q]) > 0.5);
            normals[p] = from.map(|q| normals[q]).unwrap_or([0.0, 0.0, 1.0]);
        }
    }
    let mut seen = vec![false; m];
    for s in 0..m {
        if seen[s] {
            continue;
        }
        seen[s] = true;
        let mut stack = vec![s];
        while let Some(p) = stack.pop() {
            for q in 0..m {
                if !seen[q] && mol.order(atoms[p], atoms[q]) != 0 {
                    if dot(normals[p], normals[q]) < 0.0 {
                        normals[q] = scale(normals[q], -1.0);
                    }
                    seen[q] = true;
                    stack.push(q);
                }
            }
        }
    }
    Some(Huckel { atoms, x, coeff, electrons, homo, normals })
}

/// Sample pi molecular orbital `which` (index into `x`) as a sum of 2p Slater functions.
pub fn mo_grid(mol: &Molecule, hk: &Huckel, which: usize, dim: usize) -> Grid {
    let pts: Vec<V3> = hk.atoms.iter().map(|&i| mol.atom(i).pos).collect();
    let (mut lo, mut hi) = ([f64::MAX; 3], [f64::MIN; 3]);
    for p in &pts {
        for c in 0..3 {
            lo[c] = lo[c].min(p[c]);
            hi[c] = hi[c].max(p[c]);
        }
    }
    let center = scale(add(lo, hi), 0.5);
    let size = (0..3).map(|c| hi[c] - lo[c]).fold(0.0, f64::max) + 5.0;
    let mut g = Grid::new(dim, center, size);
    let which = which.min(hk.x.len() - 1);
    let zeta = 2.2;
    g.fill_signed(|p| {
        let mut v = 0.0;
        for (b, q) in pts.iter().enumerate() {
            let d = sub(p, *q);
            let r = norm(d);
            v += hk.coeff[(b, which)] * dot(d, hk.normals[b]) * (-zeta * r).exp();
        }
        v
    });
    g
}
