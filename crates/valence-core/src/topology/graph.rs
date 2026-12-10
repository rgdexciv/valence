//! Chemical state: a petgraph undirected graph whose nodes are atoms and whose edges are bonds
//! weighted by bond order. Node indices stay contiguous (0..n), so every per-atom buffer the
//! renderer reads is addressed by the same index.

use crate::atlas::elements as E;
use crate::math::V3;
use crate::topology::custom;
use petgraph::graph::{NodeIndex, UnGraph};
use std::collections::{BTreeMap, HashSet, VecDeque};

/// Bond order code for an aromatic (1.5) bond.
pub const AROMATIC: u8 = 4;
/// Marker for "the implicit hydrogen" inside a stereo neighbour list.
pub const IMPLICIT_H: u32 = u32::MAX;

#[inline]
pub fn ni(i: usize) -> NodeIndex<u32> {
    NodeIndex::new(i)
}

#[derive(Clone, Debug)]
pub struct Atom {
    pub el: u16,
    pub charge: i8,
    /// Mass number, 0 = natural abundance.
    pub isotope: u16,
    pub aromatic: bool,
    /// -1: hydrogens implied by valence. >= 0: exactly this many implicit hydrogens.
    pub hcount: i8,
    pub pos: V3,
    /// Position on the 2D drafting grid.
    pub flat: [f64; 2],
}

impl Atom {
    pub fn new(el: u16) -> Self {
        Atom { el, charge: 0, isotope: 0, aromatic: false, hcount: -1, pos: [0.0; 3], flat: [0.0; 2] }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bond {
    pub order: u8,
}

impl Bond {
    pub fn value(&self) -> f64 {
        order_value(self.order)
    }
}

pub fn order_value(order: u8) -> f64 {
    match order {
        2 => 2.0,
        3 => 3.0,
        AROMATIC => 1.5,
        _ => 1.0,
    }
}

/// Tetrahedral stereo read from SMILES. `nbrs` is the neighbour order as written; `sign` is
/// the sign the triple product of `nbrs[1..4]` (relative to the centre) must take.
#[derive(Clone, Debug)]
pub struct StereoSpec {
    pub center: u32,
    pub nbrs: [u32; 4],
    pub sign: i8,
}

#[derive(Clone, Default)]
pub struct Molecule {
    pub g: UnGraph<Atom, Bond, u32>,
    pub stereo: Vec<StereoSpec>,
}

impl Molecule {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn n(&self) -> usize {
        self.g.node_count()
    }
    pub fn atom(&self, i: usize) -> &Atom {
        &self.g[ni(i)]
    }
    pub fn atom_mut(&mut self, i: usize) -> &mut Atom {
        &mut self.g[ni(i)]
    }
    pub fn add_atom(&mut self, a: Atom) -> usize {
        self.g.add_node(a).index()
    }
    pub fn add_bond(&mut self, a: usize, b: usize, order: u8) -> Result<usize, String> {
        if a == b {
            return Err("an atom cannot bond to itself".into());
        }
        if a >= self.n() || b >= self.n() {
            return Err("bond endpoint out of range".into());
        }
        if self.g.find_edge(ni(a), ni(b)).is_some() {
            return Err("those atoms are already bonded".into());
        }
        Ok(self.g.add_edge(ni(a), ni(b), Bond { order }).index())
    }
    /// Neighbour indices, ascending (deterministic regardless of edit history).
    pub fn nbrs(&self, i: usize) -> Vec<usize> {
        let mut v: Vec<usize> = self.g.neighbors(ni(i)).map(|x| x.index()).collect();
        v.sort_unstable();
        v
    }
    pub fn degree(&self, i: usize) -> usize {
        self.g.neighbors(ni(i)).count()
    }
    pub fn order(&self, a: usize, b: usize) -> u8 {
        self.g.find_edge(ni(a), ni(b)).map(|e| self.g[e].order).unwrap_or(0)
    }
    pub fn bond_index(&self, a: usize, b: usize) -> Option<usize> {
        self.g.find_edge(ni(a), ni(b)).map(|e| e.index())
    }
    pub fn bond_list(&self) -> Vec<(usize, usize, u8)> {
        self.g
            .edge_indices()
            .map(|e| {
                let (a, b) = self.g.edge_endpoints(e).unwrap();
                (a.index(), b.index(), self.g[e].order)
            })
            .collect()
    }
    /// Twice the bond-order sum (aromatic bonds count 1.5).
    pub fn bos2(&self, i: usize) -> u32 {
        self.g
            .edges(ni(i))
            .map(|e| match e.weight().order {
                2 => 4,
                3 => 6,
                AROMATIC => 3,
                _ => 2,
            })
            .sum()
    }
    pub fn has_multiple_bond(&self, i: usize) -> bool {
        self.g.edges(ni(i)).any(|e| e.weight().order != 1)
    }

    /// Hydrogens implied by valence on atom `i` (0 once hydrogens are explicit).
    pub fn implicit_h(&self, i: usize) -> u8 {
        let a = self.atom(i);
        if a.hcount >= 0 {
            return a.hcount as u8;
        }
        let vals = E::valences(a.el);
        if vals.is_empty() {
            return 0;
        }
        let (mut sigma, mut extra, mut arom) = (0i32, 0i32, 0i32);
        for e in self.g.edges(ni(i)) {
            match e.weight().order {
                2 => {
                    sigma += 1;
                    extra += 1;
                }
                3 => {
                    sigma += 1;
                    extra += 2;
                }
                AROMATIC => {
                    sigma += 1;
                    arom += 1;
                }
                _ => sigma += 1,
            }
        }
        let q = a.charge as i32;
        if a.aromatic || arom > 0 {
            if a.el != 6 {
                return 0;
            }
            let used = sigma + extra + if extra == 0 { 1 } else { 0 };
            return (4 - used - q.abs()).max(0) as u8;
        }
        let bos = sigma + extra;
        let group = E::el(a.el).group;
        for &v in vals {
            let v = v as i32
                + match group {
                    13 => -q,
                    14 => -q.abs(),
                    _ => q,
                };
            if v >= bos {
                return (v - bos) as u8;
            }
        }
        0
    }

    pub fn net_charge(&self) -> i32 {
        self.g.node_weights().map(|a| a.charge as i32).sum()
    }

    /// Hill-system molecular formula (implicit hydrogens included).
    pub fn formula(&self) -> String {
        let mut counts: BTreeMap<&'static str, usize> = BTreeMap::new();
        for i in 0..self.n() {
            let a = self.atom(i);
            if a.el != 0 {
                *counts.entry(E::el(a.el).sym).or_insert(0) += 1;
            }
            let h = self.implicit_h(i) as usize;
            if h > 0 {
                *counts.entry("H").or_insert(0) += h;
            }
        }
        let mut out = String::new();
        let put = |sym: &str, n: usize, out: &mut String| {
            out.push_str(sym);
            if n > 1 {
                out.push_str(&n.to_string());
            }
        };
        if let Some(c) = counts.remove("C") {
            put("C", c, &mut out);
            if let Some(h) = counts.remove("H") {
                put("H", h, &mut out);
            }
        }
        for (s, n) in counts {
            put(s, n, &mut out);
        }
        out
    }

    pub fn mol_weight(&self) -> f64 {
        (0..self.n())
            .map(|i| {
                let a = self.atom(i);
                custom::isotope_mass(a.el, a.isotope) + self.implicit_h(i) as f64 * 1.008
            })
            .sum()
    }

    /// Connected components, each sorted ascending.
    pub fn components(&self) -> Vec<Vec<usize>> {
        let n = self.n();
        let mut seen = vec![false; n];
        let mut out = vec![];
        for s in 0..n {
            if seen[s] {
                continue;
            }
            let mut comp = vec![];
            let mut q = VecDeque::from([s]);
            seen[s] = true;
            while let Some(u) = q.pop_front() {
                comp.push(u);
                for w in self.g.neighbors(ni(u)) {
                    if !seen[w.index()] {
                        seen[w.index()] = true;
                        q.push_back(w.index());
                    }
                }
            }
            comp.sort_unstable();
            out.push(comp);
        }
        out
    }

    /// Smallest ring through each ring bond (up to 12 members), each listed in ring order.
    pub fn rings(&self) -> Vec<Vec<usize>> {
        let n = self.n();
        let adj: Vec<Vec<usize>> = (0..n).map(|i| self.nbrs(i)).collect();
        let mut out: Vec<Vec<usize>> = vec![];
        let mut seen: HashSet<Vec<usize>> = HashSet::new();
        let mut bonds = self.bond_list();
        bonds.sort_unstable();
        for (a, b, _) in bonds {
            let mut par = vec![usize::MAX; n];
            let mut dist = vec![u32::MAX; n];
            let mut q = VecDeque::new();
            dist[a] = 0;
            q.push_back(a);
            let mut found = false;
            'bfs: while let Some(u) = q.pop_front() {
                if dist[u] >= 11 {
                    break;
                }
                for &w in &adj[u] {
                    if u == a && w == b {
                        continue;
                    }
                    if dist[w] == u32::MAX {
                        dist[w] = dist[u] + 1;
                        par[w] = u;
                        if w == b {
                            found = true;
                            break 'bfs;
                        }
                        q.push_back(w);
                    }
                }
            }
            if !found {
                continue;
            }
            let mut path = vec![b];
            let mut c = b;
            while c != a {
                c = par[c];
                path.push(c);
            }
            let mut key = path.clone();
            key.sort_unstable();
            if seen.insert(key) {
                out.push(path);
            }
        }
        out
    }

    /// Atoms reachable from `start` without crossing the bond start-`block`.
    pub fn side_of(&self, start: usize, block: usize) -> Vec<usize> {
        let mut seen = vec![false; self.n()];
        seen[start] = true;
        seen[block] = true;
        let mut out = vec![start];
        let mut q = VecDeque::from([start]);
        while let Some(u) = q.pop_front() {
            for w in self.g.neighbors(ni(u)) {
                let w = w.index();
                if u == start && w == block {
                    continue;
                }
                if !seen[w] {
                    seen[w] = true;
                    out.push(w);
                    q.push_back(w);
                }
            }
        }
        out
    }

    /// True when hydrogen `i` can be written implicitly on its neighbour.
    pub fn suppressible_h(&self, i: usize) -> bool {
        let a = self.atom(i);
        if a.el != 1 || a.isotope != 0 || a.charge != 0 {
            return false;
        }
        let nb = self.nbrs(i);
        nb.len() == 1 && self.atom(nb[0]).el != 1 && !E::is_metal(self.atom(nb[0]).el) && self.order(i, nb[0]) == 1
    }

    /// Copy with suppressible hydrogens folded into their parent's hydrogen count.
    /// Returns the copy and, for each new atom, its index in `self`.
    pub fn without_hydrogens(&self) -> (Molecule, Vec<usize>) {
        let n = self.n();
        let sup: Vec<bool> = (0..n).map(|i| self.suppressible_h(i)).collect();
        let mut map = vec![usize::MAX; n];
        let mut back = vec![];
        let mut m = Molecule::new();
        for i in 0..n {
            if !sup[i] {
                map[i] = m.add_atom(self.atom(i).clone());
                back.push(i);
            }
        }
        for (a, b, o) in self.bond_list() {
            if !sup[a] && !sup[b] {
                let _ = m.add_bond(map[a], map[b], o);
            }
        }
        for (j, &i) in back.iter().enumerate() {
            let k = self.nbrs(i).iter().filter(|&&w| sup[w]).count() as i32 + self.implicit_h(i) as i32;
            m.atom_mut(j).hcount = -1;
            let expected = m.implicit_h(j) as i32;
            if expected != k {
                m.atom_mut(j).hcount = k.min(9) as i8;
            }
        }
        (m, back)
    }

    pub fn positions(&self) -> Vec<V3> {
        self.g.node_weights().map(|a| a.pos).collect()
    }

    /// Remove atoms (any order given); indices of surviving atoms may change.
    pub fn remove_atoms(&mut self, mut idx: Vec<usize>) {
        idx.sort_unstable();
        idx.dedup();
        for &i in idx.iter().rev() {
            if i < self.n() {
                self.g.remove_node(ni(i));
            }
        }
        self.stereo.clear();
    }
}
