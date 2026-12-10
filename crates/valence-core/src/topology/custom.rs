//! User-defined chemistry: hypothetical elements, isotope masses and named ligands.

use crate::atlas::elements::{El, CUSTOM_BASE, MAX_Z};
use std::sync::RwLock;

#[derive(Clone, Copy, Debug)]
pub struct CustomEl {
    pub el: El,
    /// Number of bonds the element wants to form.
    pub valence: u8,
    /// Lone pairs left on the atom once those bonds are made (drives VSEPR).
    pub lone_pairs: u8,
    pub metal: bool,
    valence_ref: &'static [u8],
}

static REG: RwLock<Vec<CustomEl>> = RwLock::new(Vec::new());
static LIGANDS: RwLock<Vec<(String, String)>> = RwLock::new(Vec::new());

fn leak(s: &str) -> &'static str {
    Box::leak(s.to_string().into_boxed_str())
}

pub fn lookup(z: u16) -> Option<CustomEl> {
    let r = REG.read().ok()?;
    r.get((z.checked_sub(CUSTOM_BASE)?) as usize).copied()
}

pub fn by_symbol(s: &str) -> Option<u16> {
    let r = REG.read().ok()?;
    r.iter().position(|c| c.el.sym == s).map(|i| CUSTOM_BASE + i as u16)
}

pub fn valence_slice(z: u16) -> &'static [u8] {
    lookup(z).map(|c| c.valence_ref).unwrap_or(&[])
}

pub fn all() -> Vec<CustomEl> {
    REG.read().map(|r| r.clone()).unwrap_or_default()
}

/// Register (or update) a hypothetical element. Returns its element id.
#[allow(clippy::too_many_arguments)]
pub fn register(
    sym: &str,
    name: &str,
    mass: f64,
    en: f64,
    valence: u8,
    lone_pairs: u8,
    rcov: f64,
    rvdw: f64,
    color: u32,
    metal: bool,
) -> Result<u16, String> {
    let ok_shape = !sym.is_empty()
        && sym.len() <= 3
        && sym.chars().next().map(|c| c.is_ascii_uppercase()).unwrap_or(false)
        && sym.chars().skip(1).all(|c| c.is_ascii_lowercase());
    if !ok_shape {
        return Err("symbol must be one capital letter followed by up to two lowercase letters".into());
    }
    for z in 1..=MAX_Z {
        if crate::atlas::elements::el(z).sym == sym {
            return Err(format!("{sym} is already a real element"));
        }
    }
    if !(mass > 0.0) || !(rcov > 0.1) || !(rvdw > 0.1) {
        return Err("mass and radii must be positive".into());
    }
    if valence > 8 || lone_pairs > 3 {
        return Err("valence must be 0-8 and lone pairs 0-3".into());
    }
    let mut r = REG.write().map_err(|_| "registry poisoned".to_string())?;
    let idx = r.iter().position(|c| c.el.sym == sym).unwrap_or(r.len());
    let z = CUSTOM_BASE + idx as u16;
    let vref: &'static [u8] = if valence == 0 { &[] } else { Box::leak(vec![valence].into_boxed_slice()) };
    let c = CustomEl {
        el: El { z, sym: leak(sym), name: leak(name), mass, en, rcov, rvdw, group: 0, period: 0, color },
        valence,
        lone_pairs,
        metal,
        valence_ref: vref,
    };
    if idx == r.len() {
        if r.len() >= 50 {
            return Err("at most 50 custom elements".into());
        }
        r.push(c);
    } else {
        r[idx] = c;
    }
    Ok(z)
}

/// Isotope mass: the mass number is a good enough stand-in for a teaching tool.
pub fn isotope_mass(z: u16, mass_number: u16) -> f64 {
    if mass_number == 0 {
        crate::atlas::elements::el(z).mass
    } else {
        mass_number as f64
    }
}

/// Save a named ligand/fragment as an attachment SMILES (`*` marks the bonding atom).
pub fn register_ligand(name: &str, smiles: &str) -> Result<(), String> {
    if !smiles.contains('*') {
        return Err("a ligand needs a '*' attachment point".into());
    }
    crate::topology::smiles::parse_smiles(smiles)?;
    let mut l = LIGANDS.write().map_err(|_| "registry poisoned".to_string())?;
    if let Some(e) = l.iter_mut().find(|e| e.0 == name) {
        e.1 = smiles.to_string();
    } else {
        l.push((name.to_string(), smiles.to_string()));
    }
    Ok(())
}

pub fn ligands() -> Vec<(String, String)> {
    LIGANDS.read().map(|l| l.clone()).unwrap_or_default()
}
