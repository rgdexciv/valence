//! SMILES and MDL MOL (V2000) exchange. The SMILES lexer walks the input bytes in place and
//! allocates nothing per token; only the graph being built grows.

use crate::atlas::elements as E;
use crate::math::{sub, triple};
use crate::topology::graph::{Atom, Molecule, StereoSpec, AROMATIC, IMPLICIT_H};

const RING_SLOT: u32 = u32::MAX - 1;

struct RingOpen {
    atom: u32,
    order: Option<u8>,
    slot: usize,
}

struct Parser<'a> {
    b: &'a [u8],
    i: usize,
    mol: Molecule,
    order: Vec<Vec<u32>>,
    chir: Vec<i8>,
    prev: Option<u32>,
    pend: Option<u8>,
    stack: Vec<Option<u32>>,
    rings: Vec<Option<RingOpen>>,
}

fn organic_aromatic(c: u8) -> Option<u16> {
    match c {
        b'b' => Some(5),
        b'c' => Some(6),
        b'n' => Some(7),
        b'o' => Some(8),
        b'p' => Some(15),
        b's' => Some(16),
        _ => None,
    }
}

impl<'a> Parser<'a> {
    fn err<T>(&self, msg: &str) -> Result<T, String> {
        Err(format!("SMILES: {msg} at position {}", self.i + 1))
    }

    fn add_atom(&mut self, el: u16, aromatic: bool, charge: i8, isotope: u16, hcount: i8, chir: i8) -> Result<(), String> {
        let mut a = Atom::new(el);
        a.aromatic = aromatic;
        a.charge = charge;
        a.isotope = isotope;
        a.hcount = hcount;
        let idx = self.mol.add_atom(a) as u32;
        self.order.push(vec![]);
        self.chir.push(chir);
        if let Some(p) = self.prev {
            let both = aromatic && self.mol.atom(p as usize).aromatic;
            let o = self.pend.take().unwrap_or(if both { AROMATIC } else { 1 });
            self.mol.add_bond(p as usize, idx as usize, o)?;
            self.order[p as usize].push(idx);
            self.order[idx as usize].push(p);
        } else {
            self.pend = None;
        }
        if chir != 0 && hcount >= 1 {
            self.order[idx as usize].push(IMPLICIT_H);
        }
        self.prev = Some(idx);
        Ok(())
    }

    fn ring(&mut self, d: usize) -> Result<(), String> {
        let a = match self.prev {
            Some(a) => a,
            None => return self.err("ring-closure digit before any atom"),
        };
        if let Some(open) = self.rings[d].take() {
            if open.atom == a {
                return self.err("ring closure on the same atom");
            }
            let both = self.mol.atom(a as usize).aromatic && self.mol.atom(open.atom as usize).aromatic;
            let o = self.pend.take().or(open.order).unwrap_or(if both { AROMATIC } else { 1 });
            self.mol.add_bond(open.atom as usize, a as usize, o)?;
            self.order[open.atom as usize][open.slot] = a;
            self.order[a as usize].push(open.atom);
        } else {
            self.order[a as usize].push(RING_SLOT);
            self.rings[d] = Some(RingOpen { atom: a, order: self.pend.take(), slot: self.order[a as usize].len() - 1 });
        }
        Ok(())
    }

    fn number(&mut self) -> Option<u32> {
        let s = self.i;
        let mut v = 0u32;
        while self.i < self.b.len() && self.b[self.i].is_ascii_digit() {
            v = v.saturating_mul(10).saturating_add((self.b[self.i] - b'0') as u32);
            self.i += 1;
        }
        if self.i > s {
            Some(v)
        } else {
            None
        }
    }

    fn bracket(&mut self) -> Result<(), String> {
        self.i += 1; // '['
        let isotope = self.number().unwrap_or(0).min(999) as u16;
        if self.i >= self.b.len() {
            return self.err("unterminated '['");
        }
        let c = self.b[self.i];
        let (el, aromatic);
        if c == b'*' {
            el = 0;
            aromatic = false;
            self.i += 1;
        } else if c.is_ascii_lowercase() {
            // aromatic symbols: c n o s p b, plus se / as
            let two = self.b.get(self.i + 1).copied();
            if c == b's' && two == Some(b'e') {
                el = 34;
                self.i += 2;
            } else if c == b'a' && two == Some(b's') {
                el = 33;
                self.i += 2;
            } else if let Some(z) = organic_aromatic(c) {
                el = z;
                self.i += 1;
            } else {
                return self.err("unknown aromatic symbol");
            }
            aromatic = true;
        } else if c.is_ascii_uppercase() {
            let mut end = self.i + 1;
            while end < self.b.len() && end < self.i + 3 && self.b[end].is_ascii_lowercase() {
                end += 1;
            }
            let mut found = None;
            while end > self.i {
                let s = std::str::from_utf8(&self.b[self.i..end]).unwrap_or("");
                if let Some(z) = E::by_symbol(s) {
                    found = Some((z, end));
                    break;
                }
                end -= 1;
            }
            match found {
                Some((z, e)) => {
                    el = z;
                    self.i = e;
                }
                None => return self.err("unknown element symbol"),
            }
            aromatic = false;
        } else {
            return self.err("expected an element symbol");
        }
        let mut chir = 0i8;
        if self.b.get(self.i) == Some(&b'@') {
            self.i += 1;
            chir = -1;
            if self.b.get(self.i) == Some(&b'@') {
                self.i += 1;
                chir = 1;
            }
        }
        let mut h = 0i8;
        if self.b.get(self.i) == Some(&b'H') {
            self.i += 1;
            h = self.number().unwrap_or(1).min(9) as i8;
        }
        let mut charge = 0i32;
        while let Some(&c) = self.b.get(self.i) {
            if c == b'+' || c == b'-' {
                let s = if c == b'+' { 1 } else { -1 };
                self.i += 1;
                charge += match self.number() {
                    Some(v) => s * v.min(9) as i32,
                    None => s,
                };
            } else {
                break;
            }
        }
        if self.b.get(self.i) == Some(&b':') {
            self.i += 1;
            self.number();
        }
        if self.b.get(self.i) != Some(&b']') {
            return self.err("expected ']'");
        }
        self.i += 1;
        self.add_atom(el, aromatic, charge.clamp(-9, 9) as i8, isotope, h, chir)
    }
}

/// Parse a SMILES string. Hydrogens stay implicit; `*` becomes element 0.
pub fn parse_smiles(input: &str) -> Result<Molecule, String> {
    let s = input.trim();
    if s.is_empty() {
        return Err("SMILES: empty input".into());
    }
    let mut p = Parser {
        b: s.as_bytes(),
        i: 0,
        mol: Molecule::new(),
        order: vec![],
        chir: vec![],
        prev: None,
        pend: None,
        stack: vec![],
        rings: (0..100).map(|_| None).collect(),
    };
    while p.i < p.b.len() {
        let c = p.b[p.i];
        match c {
            b'(' => {
                if p.prev.is_none() {
                    return p.err("branch before any atom");
                }
                p.stack.push(p.prev);
                p.i += 1;
            }
            b')' => {
                match p.stack.pop() {
                    Some(x) => p.prev = x,
                    None => return p.err("unbalanced ')'"),
                }
                p.pend = None;
                p.i += 1;
            }
            b'-' => {
                p.pend = Some(1);
                p.i += 1;
            }
            b'=' => {
                p.pend = Some(2);
                p.i += 1;
            }
            b'#' => {
                p.pend = Some(3);
                p.i += 1;
            }
            b':' => {
                p.pend = Some(AROMATIC);
                p.i += 1;
            }
            b'/' | b'\\' => p.i += 1,
            b'.' => {
                p.prev = None;
                p.pend = None;
                p.i += 1;
            }
            b'0'..=b'9' => {
                p.i += 1;
                p.ring((c - b'0') as usize)?;
            }
            b'%' => {
                p.i += 1;
                let (a, b) = (p.b.get(p.i).copied(), p.b.get(p.i + 1).copied());
                match (a, b) {
                    (Some(a), Some(b)) if a.is_ascii_digit() && b.is_ascii_digit() => {
                        p.i += 2;
                        p.ring(((a - b'0') * 10 + (b - b'0')) as usize)?;
                    }
                    _ => return p.err("'%' needs two digits"),
                }
            }
            b'[' => p.bracket()?,
            b'*' => {
                p.i += 1;
                p.add_atom(0, false, 0, 0, 0, 0)?;
            }
            b'B' if p.b.get(p.i + 1) == Some(&b'r') => {
                p.i += 2;
                p.add_atom(35, false, 0, 0, -1, 0)?;
            }
            b'C' if p.b.get(p.i + 1) == Some(&b'l') => {
                p.i += 2;
                p.add_atom(17, false, 0, 0, -1, 0)?;
            }
            b'B' | b'C' | b'N' | b'O' | b'P' | b'S' | b'F' | b'I' => {
                let z = match c {
                    b'B' => 5,
                    b'C' => 6,
                    b'N' => 7,
                    b'O' => 8,
                    b'P' => 15,
                    b'S' => 16,
                    b'F' => 9,
                    _ => 53,
                };
                p.i += 1;
                p.add_atom(z, false, 0, 0, -1, 0)?;
            }
            _ => {
                if let Some(z) = organic_aromatic(c) {
                    p.i += 1;
                    p.add_atom(z, true, 0, 0, -1, 0)?;
                } else if c.is_ascii_whitespace() {
                    break;
                } else {
                    return p.err(&format!("unexpected '{}'", c as char));
                }
            }
        }
    }
    if !p.stack.is_empty() {
        return Err("SMILES: unbalanced '('".into());
    }
    if p.rings.iter().any(|r| r.is_some()) {
        return Err("SMILES: ring opened but never closed".into());
    }
    if p.mol.n() == 0 {
        return Err("SMILES: no atoms".into());
    }
    let mut mol = p.mol;
    // "aromatic" bonds that are not in a ring are plain single bonds (biphenyl linkages)
    let mut ring_bond = std::collections::HashSet::new();
    for r in mol.rings() {
        for k in 0..r.len() {
            let (a, b) = (r[k], r[(k + 1) % r.len()]);
            ring_bond.insert((a.min(b), a.max(b)));
        }
    }
    let fix: Vec<_> = mol
        .g
        .edge_indices()
        .filter(|&e| {
            let (a, b) = mol.g.edge_endpoints(e).unwrap();
            let (a, b) = (a.index(), b.index());
            mol.g[e].order == AROMATIC && !ring_bond.contains(&(a.min(b), a.max(b)))
        })
        .collect();
    for e in fix {
        mol.g[e].order = 1;
    }
    for (c, o) in p.order.iter().enumerate() {
        if p.chir[c] != 0 && o.len() == 4 && !o.contains(&RING_SLOT) {
            mol.stereo.push(StereoSpec { center: c as u32, nbrs: [o[0], o[1], o[2], o[3]], sign: p.chir[c] });
        }
    }
    crate::chemistry::organic::perceive_aromaticity(&mut mol);
    Ok(mol)
}

fn is_organic(el: u16) -> bool {
    matches!(el, 5 | 6 | 7 | 8 | 9 | 15 | 16 | 17 | 35 | 53)
}

struct Writer<'a> {
    m: &'a Molecule,
    orig: &'a Molecule,
    back: &'a [usize],
    chiral: &'a [bool],
    children: Vec<Vec<usize>>,
    closures: Vec<Vec<(usize, usize)>>, // per atom: (closure id, other atom)
    digit: Vec<Option<usize>>,          // closure id -> digit in use
    free: Vec<bool>,
    out: String,
}

impl<'a> Writer<'a> {
    fn plan(&mut self, root: usize, seen: &mut [bool]) {
        // iterative DFS recording tree children and ring-closure bonds
        let n = self.m.n();
        let mut parent = vec![usize::MAX; n];
        let mut stack = vec![(root, 0usize)];
        seen[root] = true;
        let adj: Vec<Vec<usize>> = (0..n).map(|i| self.m.nbrs(i)).collect();
        let mut closed: std::collections::HashSet<(usize, usize)> = Default::default();
        while let Some(&mut (u, ref mut k)) = stack.last_mut() {
            if *k >= adj[u].len() {
                stack.pop();
                continue;
            }
            let w = adj[u][*k];
            *k += 1;
            if w == parent[u] {
                continue;
            }
            if !seen[w] {
                seen[w] = true;
                parent[w] = u;
                self.children[u].push(w);
                stack.push((w, 0));
            } else if closed.insert((u.min(w), u.max(w))) {
                let id = self.digit.len();
                self.digit.push(None);
                self.closures[w].push((id, u));
                self.closures[u].push((id, w));
            }
        }
    }

    fn bond_sym(&self, a: usize, b: usize) -> &'static str {
        match self.m.order(a, b) {
            2 => "=",
            3 => "#",
            AROMATIC => "",
            _ => {
                if self.m.atom(a).aromatic && self.m.atom(b).aromatic {
                    "-"
                } else {
                    ""
                }
            }
        }
    }

    fn atom_text(&self, u: usize, parent: Option<usize>) -> String {
        let a = self.m.atom(u);
        let e = E::el(a.el);
        let h = self.m.implicit_h(u);
        let oi = self.back[u];
        let mut chir = "";
        if self.chiral.get(oi).copied().unwrap_or(false) {
            // neighbour order exactly as it will be written
            let mut list: Vec<Option<usize>> = vec![];
            if let Some(p) = parent {
                list.push(Some(self.back[p]));
            }
            if h == 1 {
                list.push(None);
            }
            for &(_, w) in &self.closures[u] {
                list.push(Some(self.back[w]));
            }
            for &w in &self.children[u] {
                list.push(Some(self.back[w]));
            }
            if list.len() == 4 {
                let c = self.orig.atom(oi).pos;
                let hpos = self.orig.nbrs(oi).into_iter().find(|&w| self.orig.suppressible_h(w)).map(|w| self.orig.atom(w).pos);
                let p: Vec<_> = list.iter().map(|x| x.map(|i| self.orig.atom(i).pos).or(hpos)).collect();
                if let (Some(p1), Some(p2), Some(p3)) = (p[1], p[2], p[3]) {
                    let v = triple(sub(p1, c), sub(p2, c), sub(p3, c));
                    if v.abs() > 1e-3 {
                        chir = if v < 0.0 { "@" } else { "@@" };
                    }
                }
            }
        }
        let plain = a.el != 0 && is_organic(a.el) && a.charge == 0 && a.isotope == 0 && a.hcount < 0 && chir.is_empty();
        if plain {
            return if a.aromatic { e.sym.to_ascii_lowercase() } else { e.sym.to_string() };
        }
        if a.el == 0 && a.charge == 0 && a.isotope == 0 && h == 0 {
            return "*".into();
        }
        let mut s = String::from("[");
        if a.isotope > 0 {
            s.push_str(&a.isotope.to_string());
        }
        if a.aromatic {
            s.push_str(&e.sym.to_ascii_lowercase());
        } else {
            s.push_str(e.sym);
        }
        s.push_str(chir);
        if h > 0 {
            s.push('H');
            if h > 1 {
                s.push_str(&h.to_string());
            }
        }
        if a.charge != 0 {
            s.push(if a.charge > 0 { '+' } else { '-' });
            if a.charge.abs() > 1 {
                s.push_str(&a.charge.abs().to_string());
            }
        }
        s.push(']');
        s
    }

    fn write(&mut self, u: usize, parent: Option<usize>) {
        let t = self.atom_text(u, parent);
        self.out.push_str(&t);
        let cl = self.closures[u].clone();
        for (id, w) in cl {
            let d = match self.digit[id] {
                Some(d) => {
                    self.free[d] = true;
                    self.digit[id] = None;
                    d
                }
                None => {
                    let d = (1..self.free.len()).find(|&d| self.free[d]).unwrap_or(99);
                    self.free[d] = false;
                    self.digit[id] = Some(d);
                    let sym = self.bond_sym(u, w);
                    self.out.push_str(sym);
                    d
                }
            };
            if d < 10 {
                self.out.push_str(&d.to_string());
            } else {
                self.out.push_str(&format!("%{d:02}"));
            }
        }
        let ch = self.children[u].clone();
        for (k, &w) in ch.iter().enumerate() {
            let last = k + 1 == ch.len();
            if !last {
                self.out.push('(');
            }
            let sym = self.bond_sym(u, w);
            self.out.push_str(sym);
            self.write(w, Some(u));
            if !last {
                self.out.push(')');
            }
        }
    }
}

/// Write SMILES. `chiral[i]` marks atoms of `mol` whose handedness should be written from
/// their 3D coordinates (pass an empty slice on the 2D grid).
pub fn to_smiles(mol: &Molecule, chiral: &[bool]) -> String {
    if mol.n() == 0 {
        return String::new();
    }
    let (m, back) = mol.without_hydrogens();
    let n = m.n();
    let mut w = Writer {
        m: &m,
        orig: mol,
        back: &back,
        chiral,
        children: vec![vec![]; n],
        closures: vec![vec![]; n],
        digit: vec![],
        free: vec![true; 100],
        out: String::new(),
    };
    let mut seen = vec![false; n];
    let mut roots = vec![];
    for r in 0..n {
        if !seen[r] {
            w.plan(r, &mut seen);
            roots.push(r);
        }
    }
    for (k, r) in roots.into_iter().enumerate() {
        if k > 0 {
            w.out.push('.');
        }
        w.write(r, None);
    }
    w.out
}

/// MDL MOL V2000 with the current coordinates (explicit atoms only).
pub fn to_molfile(mol: &Molecule, title: &str, flat: bool) -> String {
    let mut s = String::new();
    s.push_str(&title.replace('\n', " "));
    s.push_str("\n  Valence\n\n");
    let bonds = mol.bond_list();
    s.push_str(&format!("{:>3}{:>3}  0  0  0  0  0  0  0  0999 V2000\n", mol.n().min(999), bonds.len().min(999)));
    for i in 0..mol.n() {
        let a = mol.atom(i);
        let p = if flat { [a.flat[0], a.flat[1], 0.0] } else { a.pos };
        let sym = if a.el == 0 { "R#" } else { E::el(a.el).sym };
        s.push_str(&format!("{:>10.4}{:>10.4}{:>10.4} {:<3} 0  0  0  0  0  0  0  0  0  0  0  0\n", p[0], p[1], p[2], sym));
    }
    for (a, b, o) in bonds {
        s.push_str(&format!("{:>3}{:>3}{:>3}  0\n", a + 1, b + 1, o));
    }
    let charged: Vec<(usize, i8)> = (0..mol.n()).filter(|&i| mol.atom(i).charge != 0).map(|i| (i + 1, mol.atom(i).charge)).collect();
    for chunk in charged.chunks(8) {
        s.push_str(&format!("M  CHG{:>3}", chunk.len()));
        for (i, q) in chunk {
            s.push_str(&format!("{:>4}{:>4}", i, q));
        }
        s.push('\n');
    }
    let iso: Vec<(usize, u16)> = (0..mol.n()).filter(|&i| mol.atom(i).isotope != 0).map(|i| (i + 1, mol.atom(i).isotope)).collect();
    for chunk in iso.chunks(8) {
        s.push_str(&format!("M  ISO{:>3}", chunk.len()));
        for (i, q) in chunk {
            s.push_str(&format!("{:>4}{:>4}", i, q));
        }
        s.push('\n');
    }
    s.push_str("M  END\n");
    s
}

fn field(line: &str, a: usize, b: usize) -> &str {
    let e = b.min(line.len());
    if a >= e {
        ""
    } else {
        line.get(a..e).unwrap_or("").trim()
    }
}

/// Read MDL MOL V2000. Returns the molecule and whether it carries 3D coordinates.
/// Atoms read from a MOL file never get implicit hydrogens unless the file is 2D.
pub fn parse_molfile(text: &str) -> Result<(Molecule, bool), String> {
    let lines: Vec<&str> = text.lines().collect();
    let ci = lines
        .iter()
        .position(|l| l.contains("V2000"))
        .ok_or_else(|| "MOL: only V2000 files are supported".to_string())?;
    let counts = lines[ci];
    let na: usize = field(counts, 0, 3).parse().map_err(|_| "MOL: bad atom count".to_string())?;
    let nb: usize = field(counts, 3, 6).parse().map_err(|_| "MOL: bad bond count".to_string())?;
    if lines.len() < ci + 1 + na + nb {
        return Err("MOL: file is shorter than its counts line says".into());
    }
    let mut mol = Molecule::new();
    let mut is3d = false;
    for k in 0..na {
        let l = lines[ci + 1 + k];
        let x: f64 = field(l, 0, 10).parse().map_err(|_| format!("MOL: bad x on atom {}", k + 1))?;
        let y: f64 = field(l, 10, 20).parse().map_err(|_| format!("MOL: bad y on atom {}", k + 1))?;
        let z: f64 = field(l, 20, 30).parse().map_err(|_| format!("MOL: bad z on atom {}", k + 1))?;
        // "NaN", "inf" and "1e300" all parse as f64 and would poison the solver
        if ![x, y, z].iter().all(|v| v.abs() < 1e5) {
            return Err(format!("MOL: coordinate out of range on atom {}", k + 1));
        }
        let sym = field(l, 31, 34);
        let el = if sym == "R#" || sym == "*" || sym == "A" {
            0
        } else {
            E::by_symbol(sym).ok_or_else(|| format!("MOL: unknown element '{sym}'"))?
        };
        if z.abs() > 1e-3 {
            is3d = true;
        }
        let mut a = Atom::new(el);
        a.pos = [x, y, z];
        a.flat = [x, y];
        mol.add_atom(a);
    }
    for k in 0..nb {
        let l = lines[ci + 1 + na + k];
        let a: usize = field(l, 0, 3).parse().map_err(|_| format!("MOL: bad bond {}", k + 1))?;
        let b: usize = field(l, 3, 6).parse().map_err(|_| format!("MOL: bad bond {}", k + 1))?;
        let t: u8 = field(l, 6, 9).parse().map_err(|_| format!("MOL: bad bond {}", k + 1))?;
        if a == 0 || b == 0 || a > na || b > na {
            return Err(format!("MOL: bond {} points outside the atom list", k + 1));
        }
        let o = if (1..=4).contains(&t) { t } else { 1 };
        mol.add_bond(a - 1, b - 1, o)?;
    }
    for l in &lines[ci + 1 + na + nb..] {
        let kind = if l.starts_with("M  CHG") {
            1
        } else if l.starts_with("M  ISO") {
            2
        } else {
            continue;
        };
        let cnt: usize = field(l, 6, 9).parse().unwrap_or(0);
        for j in 0..cnt {
            let i: usize = field(l, 9 + j * 8, 13 + j * 8).parse().unwrap_or(0);
            let v: i32 = field(l, 13 + j * 8, 17 + j * 8).parse().unwrap_or(0);
            if i >= 1 && i <= na {
                if kind == 1 {
                    mol.atom_mut(i - 1).charge = v.clamp(-9, 9) as i8;
                } else {
                    mol.atom_mut(i - 1).isotope = v.clamp(0, 999) as u16;
                }
            }
        }
    }
    for (a, b, o) in mol.bond_list() {
        if o == AROMATIC {
            mol.atom_mut(a).aromatic = true;
            mol.atom_mut(b).aromatic = true;
        }
    }
    let has_h = (0..na).any(|i| mol.atom(i).el == 1);
    if is3d || has_h {
        for i in 0..na {
            mol.atom_mut(i).hcount = 0;
        }
    } else {
        crate::chemistry::organic::perceive_aromaticity(&mut mol);
    }
    Ok((mol, is3d))
}
