//! 2D structure layout: regular polygons for rings (fused edge-to-edge), zig-zag chains and
//! substituents fanned into the largest free angle. This is the flat drawing the folding
//! kernel starts from when a molecule arrives as SMILES instead of a sketch.

use crate::topology::graph::Molecule;
use std::f64::consts::PI;

/// Bond length on the drafting grid, in angstrom.
pub const L: f64 = 1.5;

type P2 = [f64; 2];

fn sub2(a: P2, b: P2) -> P2 {
    [a[0] - b[0], a[1] - b[1]]
}
fn add2(a: P2, b: P2) -> P2 {
    [a[0] + b[0], a[1] + b[1]]
}
fn len2(a: P2) -> f64 {
    (a[0] * a[0] + a[1] * a[1]).sqrt()
}
fn unit2(a: P2) -> P2 {
    let l = len2(a);
    if l < 1e-9 {
        [1.0, 0.0]
    } else {
        [a[0] / l, a[1] / l]
    }
}
fn polar(c: P2, r: f64, ang: f64) -> P2 {
    [c[0] + r * ang.cos(), c[1] + r * ang.sin()]
}

struct Ctx<'a> {
    mol: &'a Molecule,
    p: Vec<P2>,
    placed: Vec<bool>,
    rings: Vec<Vec<usize>>,
    ring_done: Vec<bool>,
    adj: Vec<Vec<usize>>,
}

impl<'a> Ctx<'a> {
    fn share_ring(&self, a: usize, b: usize) -> bool {
        self.rings.iter().any(|r| r.contains(&a) && r.contains(&b))
    }

    fn centroid(&self, atoms: &[usize]) -> P2 {
        let mut c = [0.0, 0.0];
        let mut k = 0.0;
        for &a in atoms {
            if self.placed[a] {
                c = add2(c, self.p[a]);
                k += 1.0;
            }
        }
        if k > 0.0 {
            [c[0] / k, c[1] / k]
        } else {
            c
        }
    }

    fn place_polygon(&mut self, ring: &[usize], center: P2, start: f64, step: f64) {
        let n = ring.len();
        let r = L / (2.0 * (PI / n as f64).sin());
        for (k, &a) in ring.iter().enumerate() {
            if !self.placed[a] {
                self.p[a] = polar(center, r, start + step * k as f64);
                self.placed[a] = true;
            }
        }
    }

    /// Place the unplaced atoms of ring `ri`, which touches at least one placed atom.
    fn attach_ring(&mut self, ri: usize, comp: &[usize]) {
        let ring = self.rings[ri].clone();
        let n = ring.len();
        let shared: Vec<usize> = (0..n).filter(|&k| self.placed[ring[k]]).collect();
        let r = L / (2.0 * (PI / n as f64).sin());
        let step = 2.0 * PI / n as f64;
        if shared.len() == 1 {
            let k0 = shared[0];
            let a = ring[k0];
            let mut out = [0.0, 0.0];
            for &w in &self.adj[a] {
                if self.placed[w] {
                    out = add2(out, unit2(sub2(self.p[a], self.p[w])));
                }
            }
            let out = unit2(out);
            let c = [self.p[a][0] + out[0] * r, self.p[a][1] + out[1] * r];
            let start = (self.p[a][1] - c[1]).atan2(self.p[a][0] - c[0]);
            let order: Vec<usize> = (0..n).map(|k| ring[(k0 + k) % n]).collect();
            self.place_polygon(&order, c, start, step);
            return;
        }
        let adjacent_pair = shared.len() == 2 && ((shared[1] - shared[0]) == 1 || (shared[0] == 0 && shared[1] == n - 1));
        if adjacent_pair {
            // fused ring: mirror a regular polygon across the shared edge
            let (ka, kb) = if shared[0] == 0 && shared[1] == n - 1 { (n - 1, 0) } else { (shared[0], shared[1]) };
            let (a, b) = (ring[ka], ring[kb]);
            let mid = [(self.p[a][0] + self.p[b][0]) / 2.0, (self.p[a][1] + self.p[b][1]) / 2.0];
            let other = self
                .rings
                .iter()
                .enumerate()
                .find(|(j, rr)| *j != ri && self.ring_done[*j] && rr.contains(&a) && rr.contains(&b))
                .map(|(_, rr)| self.centroid(rr))
                .unwrap_or_else(|| self.centroid(comp));
            let nrm = unit2(sub2(mid, other));
            let apothem = r * (PI / n as f64).cos();
            let c = [mid[0] + nrm[0] * apothem, mid[1] + nrm[1] * apothem];
            let aa = (self.p[a][1] - c[1]).atan2(self.p[a][0] - c[0]);
            let ab = (self.p[b][1] - c[1]).atan2(self.p[b][0] - c[0]);
            let mut d = ab - aa;
            while d > PI {
                d -= 2.0 * PI;
            }
            while d < -PI {
                d += 2.0 * PI;
            }
            let s = if d >= 0.0 { step } else { -step };
            let order: Vec<usize> = (0..n).map(|k| ring[(ka + k) % n]).collect();
            self.place_polygon(&order, c, aa, s);
            return;
        }
        // bridged: hang each unplaced run on an arc between its two placed anchors
        let sys_c = self.centroid(comp);
        let mut k = 0;
        // start the scan on a placed atom
        while !self.placed[ring[k % n]] {
            k += 1;
        }
        let start = k % n;
        let mut t = 0;
        while t < n {
            let cur = (start + t) % n;
            if self.placed[ring[cur]] {
                t += 1;
                continue;
            }
            let mut run = vec![];
            let mut u = t;
            while u < n && !self.placed[ring[(start + u) % n]] {
                run.push(ring[(start + u) % n]);
                u += 1;
            }
            let p0 = self.p[ring[(start + t - 1) % n]];
            let q0 = self.p[ring[(start + u) % n]];
            let base = sub2(q0, p0);
            let bl = len2(base).max(1e-6);
            let mut nrm = [-base[1] / bl, base[0] / bl];
            let midp = [(p0[0] + q0[0]) / 2.0, (p0[1] + q0[1]) / 2.0];
            let away = sub2(midp, sys_c);
            if nrm[0] * away[0] + nrm[1] * away[1] < 0.0 {
                nrm = [-nrm[0], -nrm[1]];
            }
            let m = run.len();
            let h = L * 0.75 * (m as f64).sqrt();
            for (j, &a) in run.iter().enumerate() {
                let f = (j + 1) as f64 / (m + 1) as f64;
                let bulge = h * (PI * f).sin();
                self.p[a] = [p0[0] + base[0] * f + nrm[0] * bulge, p0[1] + base[1] * f + nrm[1] * bulge];
                self.placed[a] = true;
            }
            t = u;
        }
    }

    fn is_linear(&self, a: usize) -> bool {
        let orders: Vec<u8> = self.adj[a].iter().map(|&w| self.mol.order(a, w)).collect();
        orders.len() == 2 && (orders.contains(&3) || orders.iter().all(|&o| o == 2))
    }

    fn place_substituents(&mut self, a: usize, list: &[usize]) {
        let k = list.len();
        let pa = self.p[a];
        let occ: Vec<usize> = self.adj[a].iter().copied().filter(|&w| self.placed[w]).collect();
        let mut angs: Vec<f64> = vec![];
        if occ.is_empty() {
            for j in 0..k {
                angs.push(2.0 * PI * j as f64 / k as f64);
            }
        } else if occ.len() == 1 {
            let pp = self.p[occ[0]];
            let tp = (pp[1] - pa[1]).atan2(pp[0] - pa[0]);
            if self.is_linear(a) && k == 1 {
                angs.push(tp + PI);
            } else {
                match k {
                    1 => {
                        // zig-zag: land on the opposite side from the parent's other neighbour
                        let grand = self.adj[occ[0]].iter().copied().find(|&g| g != a && self.placed[g]);
                        let c1 = polar(pa, L, tp + 2.0 * PI / 3.0);
                        let c2 = polar(pa, L, tp - 2.0 * PI / 3.0);
                        let pick_first = match grand {
                            Some(g) => len2(sub2(c1, self.p[g])) >= len2(sub2(c2, self.p[g])),
                            None => true,
                        };
                        angs.push(if pick_first { tp + 2.0 * PI / 3.0 } else { tp - 2.0 * PI / 3.0 });
                    }
                    2 => {
                        angs.push(tp + 2.0 * PI / 3.0);
                        angs.push(tp - 2.0 * PI / 3.0);
                    }
                    3 => {
                        angs.push(tp + PI / 2.0);
                        angs.push(tp + PI);
                        angs.push(tp - PI / 2.0);
                    }
                    _ => {
                        for j in 1..=k {
                            angs.push(tp + 2.0 * PI * j as f64 / (k + 1) as f64);
                        }
                    }
                }
            }
        } else {
            let mut oa: Vec<f64> = occ.iter().map(|&w| (self.p[w][1] - pa[1]).atan2(self.p[w][0] - pa[0])).collect();
            oa.sort_by(|x, y| x.partial_cmp(y).unwrap());
            let mut best = (0.0, 0.0);
            for j in 0..oa.len() {
                let s = oa[j];
                let e = if j + 1 < oa.len() { oa[j + 1] } else { oa[0] + 2.0 * PI };
                if e - s > best.1 {
                    best = (s, e - s);
                }
            }
            for j in 1..=k {
                angs.push(best.0 + best.1 * j as f64 / (k + 1) as f64);
            }
        }
        for (j, &w) in list.iter().enumerate() {
            self.p[w] = polar(pa, L, angs[j]);
            self.placed[w] = true;
        }
    }
}

/// Lay out every atom from scratch.
pub fn layout(mol: &mut Molecule) {
    let mut placed = vec![false; mol.n()];
    layout_partial(mol, &mut placed, true);
}

/// Lay out the atoms not yet marked in `placed`, growing from the ones that are.
/// With `pack`, fresh components are lined up left to right.
pub fn layout_partial(mol: &mut Molecule, placed: &mut Vec<bool>, pack: bool) {
    let n = mol.n();
    placed.resize(n, false);
    let rings = mol.rings();
    let mut cx = Ctx {
        mol,
        p: (0..n).map(|i| mol.atom(i).flat).collect(),
        placed: placed.clone(),
        ring_done: vec![false; rings.len()],
        rings,
        adj: (0..n).map(|i| mol.nbrs(i)).collect(),
    };
    let comps = mol.components();
    let mut cursor = cx
        .placed
        .iter()
        .enumerate()
        .filter(|(_, &b)| b)
        .map(|(i, _)| cx.p[i][0])
        .fold(f64::MIN, f64::max);
    cursor = if cursor == f64::MIN { 0.0 } else { cursor + 3.0 };
    for comp in &comps {
        let fresh = !comp.iter().any(|&a| cx.placed[a]);
        if fresh {
            let ring0 = (0..cx.rings.len()).find(|&r| comp.contains(&cx.rings[r][0]));
            match ring0 {
                Some(r) => {
                    let ring = cx.rings[r].clone();
                    let nr = ring.len() as f64;
                    // flat-topped hexagons, point-up pentagons
                    cx.place_polygon(&ring, [0.0, 0.0], PI / 2.0 - PI / nr * ((ring.len() + 1) % 2) as f64, 2.0 * PI / nr);
                    cx.ring_done[r] = true;
                }
                None => {
                    let s = comp.iter().copied().find(|&a| cx.adj[a].len() == 1).unwrap_or(comp[0]);
                    cx.p[s] = [0.0, 0.0];
                    cx.placed[s] = true;
                }
            }
        }
        loop {
            let mut progress = false;
            // finish ring systems first
            loop {
                let mut any = false;
                for r in 0..cx.rings.len() {
                    if cx.ring_done[r] || !comp.contains(&cx.rings[r][0]) {
                        continue;
                    }
                    let shared = cx.rings[r].iter().filter(|&&a| cx.placed[a]).count();
                    if shared == 0 {
                        continue;
                    }
                    if shared < cx.rings[r].len() {
                        cx.attach_ring(r, comp);
                    }
                    cx.ring_done[r] = true;
                    any = true;
                    progress = true;
                }
                if !any {
                    break;
                }
            }
            for &a in comp {
                if !cx.placed[a] {
                    continue;
                }
                let list: Vec<usize> = cx.adj[a].iter().copied().filter(|&w| !cx.placed[w] && !cx.share_ring(a, w)).collect();
                if list.is_empty() {
                    continue;
                }
                cx.place_substituents(a, &list);
                progress = true;
            }
            if !progress {
                break;
            }
        }
        // anything still unplaced (a ring reached only through an unfinished ring): drop it nearby
        for &a in comp {
            if !cx.placed[a] {
                let near = cx.adj[a].iter().copied().find(|&w| cx.placed[w]);
                cx.p[a] = match near {
                    Some(w) => [cx.p[w][0] + L, cx.p[w][1] + 0.3 * (a % 5) as f64],
                    None => [0.0, 0.0],
                };
                cx.placed[a] = true;
            }
        }
        if fresh && pack {
            let (mut lo, mut hi, mut ylo, mut yhi) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
            for &a in comp {
                lo = lo.min(cx.p[a][0]);
                hi = hi.max(cx.p[a][0]);
                ylo = ylo.min(cx.p[a][1]);
                yhi = yhi.max(cx.p[a][1]);
            }
            let (dx, dy) = (cursor - lo, -(ylo + yhi) / 2.0);
            for &a in comp {
                cx.p[a][0] += dx;
                cx.p[a][1] += dy;
            }
            cursor += (hi - lo) + 3.0;
        }
    }
    let (p, pl) = (cx.p, cx.placed);
    // centre a whole fresh layout on the origin
    if pack && !placed.iter().any(|&b| b) && n > 0 {
        let (mut lo, mut hi) = (f64::MAX, f64::MIN);
        for q in &p {
            lo = lo.min(q[0]);
            hi = hi.max(q[0]);
        }
        let shift = (lo + hi) / 2.0;
        for i in 0..n {
            mol.atom_mut(i).flat = [p[i][0] - shift, p[i][1]];
        }
    } else {
        for i in 0..n {
            mol.atom_mut(i).flat = p[i];
        }
    }
    *placed = pl;
}

/// Rigidly fit `src` onto `dst` in the plane (reflection allowed); used so a re-flattened
/// molecule lands where its 3D projection already is.
pub fn fit_2d(src: &mut [[f64; 2]], dst: &[[f64; 2]]) {
    let n = src.len().min(dst.len());
    if n == 0 {
        return;
    }
    let cen = |v: &[[f64; 2]]| {
        let mut c = [0.0, 0.0];
        for q in v.iter().take(n) {
            c = add2(c, *q);
        }
        [c[0] / n as f64, c[1] / n as f64]
    };
    let (cs, cd) = (cen(src), cen(dst));
    let mut best: Option<(f64, f64, f64)> = None; // (residual, angle, mirror)
    for mirror in [1.0, -1.0] {
        let (mut sxx, mut sxy) = (0.0, 0.0);
        for i in 0..n {
            let a = [(src[i][0] - cs[0]) * mirror, src[i][1] - cs[1]];
            let b = sub2(dst[i], cd);
            sxx += a[0] * b[0] + a[1] * b[1];
            sxy += a[0] * b[1] - a[1] * b[0];
        }
        let ang = sxy.atan2(sxx);
        let (s, c) = ang.sin_cos();
        let mut res = 0.0;
        for i in 0..n {
            let a = [(src[i][0] - cs[0]) * mirror, src[i][1] - cs[1]];
            let r = [a[0] * c - a[1] * s, a[0] * s + a[1] * c];
            let b = sub2(dst[i], cd);
            res += (r[0] - b[0]).powi(2) + (r[1] - b[1]).powi(2);
        }
        if best.map(|b| res < b.0).unwrap_or(true) {
            best = Some((res, ang, mirror));
        }
    }
    let (_, ang, mirror) = best.unwrap();
    let (s, c) = ang.sin_cos();
    for q in src.iter_mut() {
        let a = [(q[0] - cs[0]) * mirror, q[1] - cs[1]];
        *q = [a[0] * c - a[1] * s + cd[0], a[0] * s + a[1] * c + cd[1]];
    }
}
