//! Element data for Z = 1..86.
//! Masses: IUPAC abridged. Electronegativity: Pauling. Covalent radii: Cordero et al. 2008.
//! Van der Waals radii: Bondi (main group) and Alvarez 2013 (metals). Colours: Jmol/CPK,
//! with carbon darkened and hydrogen cooled for a dark canvas.

use crate::topology::custom;

#[derive(Clone, Copy, Debug)]
pub struct El {
    pub z: u16,
    pub sym: &'static str,
    pub name: &'static str,
    pub mass: f64,
    pub en: f64,
    pub rcov: f64,
    pub rvdw: f64,
    pub group: u8,
    pub period: u8,
    pub color: u32,
}

type Row = (&'static str, &'static str, f64, f64, f64, f64, u8, u8, u32);

pub const MAX_Z: u16 = 86;
pub const CUSTOM_BASE: u16 = 200;

static T: [Row; 87] = [
    ("*", "Attachment point", 0.0, 0.0, 0.31, 1.20, 0, 0, 0x8A97B2),
    ("H", "Hydrogen", 1.008, 2.20, 0.31, 1.20, 1, 1, 0xF2F6FF),
    ("He", "Helium", 4.0026, 0.0, 0.28, 1.40, 18, 1, 0xD9FFFF),
    ("Li", "Lithium", 6.94, 0.98, 1.28, 1.82, 1, 2, 0xCC80FF),
    ("Be", "Beryllium", 9.0122, 1.57, 0.96, 1.53, 2, 2, 0xC2FF00),
    ("B", "Boron", 10.81, 2.04, 0.84, 1.92, 13, 2, 0xFFB5B5),
    ("C", "Carbon", 12.011, 2.55, 0.76, 1.70, 14, 2, 0x5F6878),
    ("N", "Nitrogen", 14.007, 3.04, 0.71, 1.55, 15, 2, 0x3D6BFF),
    ("O", "Oxygen", 15.999, 3.44, 0.66, 1.52, 16, 2, 0xFF3B3B),
    ("F", "Fluorine", 18.998, 3.98, 0.57, 1.47, 17, 2, 0x90E050),
    ("Ne", "Neon", 20.180, 0.0, 0.58, 1.54, 18, 2, 0xB3E3F5),
    ("Na", "Sodium", 22.990, 0.93, 1.66, 2.27, 1, 3, 0xAB5CF2),
    ("Mg", "Magnesium", 24.305, 1.31, 1.41, 1.73, 2, 3, 0x8AFF00),
    ("Al", "Aluminium", 26.982, 1.61, 1.21, 1.84, 13, 3, 0xBFA6A6),
    ("Si", "Silicon", 28.085, 1.90, 1.11, 2.10, 14, 3, 0xF0C8A0),
    ("P", "Phosphorus", 30.974, 2.19, 1.07, 1.80, 15, 3, 0xFF8000),
    ("S", "Sulfur", 32.06, 2.58, 1.05, 1.80, 16, 3, 0xFFE030),
    ("Cl", "Chlorine", 35.45, 3.16, 1.02, 1.75, 17, 3, 0x1FF01F),
    ("Ar", "Argon", 39.948, 0.0, 1.06, 1.88, 18, 3, 0x80D1E3),
    ("K", "Potassium", 39.098, 0.82, 2.03, 2.75, 1, 4, 0x8F40D4),
    ("Ca", "Calcium", 40.078, 1.00, 1.76, 2.31, 2, 4, 0x3DFF00),
    ("Sc", "Scandium", 44.956, 1.36, 1.70, 2.15, 3, 4, 0xE6E6E6),
    ("Ti", "Titanium", 47.867, 1.54, 1.60, 2.11, 4, 4, 0xBFC2C7),
    ("V", "Vanadium", 50.942, 1.63, 1.53, 2.07, 5, 4, 0xA6A6AB),
    ("Cr", "Chromium", 51.996, 1.66, 1.39, 2.06, 6, 4, 0x8A99C7),
    ("Mn", "Manganese", 54.938, 1.55, 1.39, 2.05, 7, 4, 0x9C7AC7),
    ("Fe", "Iron", 55.845, 1.83, 1.32, 2.04, 8, 4, 0xE06633),
    ("Co", "Cobalt", 58.933, 1.88, 1.26, 2.00, 9, 4, 0xF090A0),
    ("Ni", "Nickel", 58.693, 1.91, 1.24, 1.97, 10, 4, 0x50D050),
    ("Cu", "Copper", 63.546, 1.90, 1.32, 1.96, 11, 4, 0xC88033),
    ("Zn", "Zinc", 65.38, 1.65, 1.22, 2.01, 12, 4, 0x7D80B0),
    ("Ga", "Gallium", 69.723, 1.81, 1.22, 1.87, 13, 4, 0xC28F8F),
    ("Ge", "Germanium", 72.630, 2.01, 1.20, 2.11, 14, 4, 0x668F8F),
    ("As", "Arsenic", 74.922, 2.18, 1.19, 1.85, 15, 4, 0xBD80E3),
    ("Se", "Selenium", 78.971, 2.55, 1.20, 1.90, 16, 4, 0xFFA100),
    ("Br", "Bromine", 79.904, 2.96, 1.20, 1.85, 17, 4, 0xA62929),
    ("Kr", "Krypton", 83.798, 3.00, 1.16, 2.02, 18, 4, 0x5CB8D1),
    ("Rb", "Rubidium", 85.468, 0.82, 2.20, 3.03, 1, 5, 0x702EB0),
    ("Sr", "Strontium", 87.62, 0.95, 1.95, 2.49, 2, 5, 0x00FF00),
    ("Y", "Yttrium", 88.906, 1.22, 1.90, 2.32, 3, 5, 0x94FFFF),
    ("Zr", "Zirconium", 91.224, 1.33, 1.75, 2.23, 4, 5, 0x94E0E0),
    ("Nb", "Niobium", 92.906, 1.60, 1.64, 2.18, 5, 5, 0x73C2C9),
    ("Mo", "Molybdenum", 95.95, 2.16, 1.54, 2.17, 6, 5, 0x54B5B5),
    ("Tc", "Technetium", 98.0, 1.90, 1.47, 2.16, 7, 5, 0x3B9E9E),
    ("Ru", "Ruthenium", 101.07, 2.20, 1.46, 2.13, 8, 5, 0x248F8F),
    ("Rh", "Rhodium", 102.91, 2.28, 1.42, 2.10, 9, 5, 0x0A7D8C),
    ("Pd", "Palladium", 106.42, 2.20, 1.39, 2.10, 10, 5, 0x006985),
    ("Ag", "Silver", 107.87, 1.93, 1.45, 2.11, 11, 5, 0xC0C0C0),
    ("Cd", "Cadmium", 112.41, 1.69, 1.44, 2.18, 12, 5, 0xFFD98F),
    ("In", "Indium", 114.82, 1.78, 1.42, 1.93, 13, 5, 0xA67573),
    ("Sn", "Tin", 118.71, 1.96, 1.39, 2.17, 14, 5, 0x668080),
    ("Sb", "Antimony", 121.76, 2.05, 1.39, 2.06, 15, 5, 0x9E63B5),
    ("Te", "Tellurium", 127.60, 2.10, 1.38, 2.06, 16, 5, 0xD47A00),
    ("I", "Iodine", 126.90, 2.66, 1.39, 1.98, 17, 5, 0x940094),
    ("Xe", "Xenon", 131.29, 2.60, 1.40, 2.16, 18, 5, 0x429EB0),
    ("Cs", "Caesium", 132.91, 0.79, 2.44, 3.43, 1, 6, 0x57178F),
    ("Ba", "Barium", 137.33, 0.89, 2.15, 2.68, 2, 6, 0x00C900),
    ("La", "Lanthanum", 138.91, 1.10, 2.07, 2.43, 3, 6, 0x70D4FF),
    ("Ce", "Cerium", 140.12, 1.12, 2.04, 2.42, 3, 6, 0xFFFFC7),
    ("Pr", "Praseodymium", 140.91, 1.13, 2.03, 2.40, 3, 6, 0xD9FFC7),
    ("Nd", "Neodymium", 144.24, 1.14, 2.01, 2.39, 3, 6, 0xC7FFC7),
    ("Pm", "Promethium", 145.0, 1.13, 1.99, 2.38, 3, 6, 0xA3FFC7),
    ("Sm", "Samarium", 150.36, 1.17, 1.98, 2.36, 3, 6, 0x8FFFC7),
    ("Eu", "Europium", 151.96, 1.20, 1.98, 2.35, 3, 6, 0x61FFC7),
    ("Gd", "Gadolinium", 157.25, 1.20, 1.96, 2.34, 3, 6, 0x45FFC7),
    ("Tb", "Terbium", 158.93, 1.10, 1.94, 2.33, 3, 6, 0x30FFC7),
    ("Dy", "Dysprosium", 162.50, 1.22, 1.92, 2.31, 3, 6, 0x1FFFC7),
    ("Ho", "Holmium", 164.93, 1.23, 1.92, 2.30, 3, 6, 0x00FF9C),
    ("Er", "Erbium", 167.26, 1.24, 1.89, 2.29, 3, 6, 0x00E675),
    ("Tm", "Thulium", 168.93, 1.25, 1.90, 2.27, 3, 6, 0x00D452),
    ("Yb", "Ytterbium", 173.05, 1.10, 1.87, 2.26, 3, 6, 0x00BF38),
    ("Lu", "Lutetium", 174.97, 1.27, 1.87, 2.24, 3, 6, 0x00AB24),
    ("Hf", "Hafnium", 178.49, 1.30, 1.75, 2.23, 4, 6, 0x4DC2FF),
    ("Ta", "Tantalum", 180.95, 1.50, 1.70, 2.22, 5, 6, 0x4DA6FF),
    ("W", "Tungsten", 183.84, 2.36, 1.62, 2.18, 6, 6, 0x2194D6),
    ("Re", "Rhenium", 186.21, 1.90, 1.51, 2.16, 7, 6, 0x267DAB),
    ("Os", "Osmium", 190.23, 2.20, 1.44, 2.16, 8, 6, 0x266696),
    ("Ir", "Iridium", 192.22, 2.20, 1.41, 2.13, 9, 6, 0x175487),
    ("Pt", "Platinum", 195.08, 2.28, 1.36, 2.13, 10, 6, 0xD0D0E0),
    ("Au", "Gold", 196.97, 2.54, 1.36, 2.14, 11, 6, 0xFFD123),
    ("Hg", "Mercury", 200.59, 2.00, 1.32, 2.23, 12, 6, 0xB8B8D0),
    ("Tl", "Thallium", 204.38, 1.62, 1.45, 1.96, 13, 6, 0xA6544D),
    ("Pb", "Lead", 207.2, 2.33, 1.46, 2.02, 14, 6, 0x575961),
    ("Bi", "Bismuth", 208.98, 2.02, 1.48, 2.07, 15, 6, 0x9E4FB5),
    ("Po", "Polonium", 209.0, 2.00, 1.40, 1.97, 16, 6, 0xAB5C00),
    ("At", "Astatine", 210.0, 2.20, 1.50, 2.02, 17, 6, 0x754F45),
    ("Rn", "Radon", 222.0, 0.0, 1.50, 2.20, 18, 6, 0x428296),
];

pub fn el(z: u16) -> El {
    if z >= CUSTOM_BASE {
        if let Some(c) = custom::lookup(z) {
            return c.el;
        }
    }
    let i = if z <= MAX_Z { z as usize } else { 0 };
    let r = T[i];
    El { z: i as u16, sym: r.0, name: r.1, mass: r.2, en: r.3, rcov: r.4, rvdw: r.5, group: r.6, period: r.7, color: r.8 }
}

pub fn by_symbol(s: &str) -> Option<u16> {
    if let Some(z) = custom::by_symbol(s) {
        return Some(z);
    }
    (1..=MAX_Z).find(|&z| T[z as usize].0 == s)
}

pub fn is_f_block(z: u16) -> bool {
    (58..=71).contains(&z)
}

pub fn is_transition(z: u16) -> bool {
    if z >= CUSTOM_BASE {
        return false;
    }
    let g = el(z).group;
    (3..=12).contains(&g) || is_f_block(z)
}

pub fn is_metal(z: u16) -> bool {
    if z >= CUSTOM_BASE {
        return custom::lookup(z).map(|c| c.metal).unwrap_or(false);
    }
    if z == 0 || z == 1 {
        return false;
    }
    let g = el(z).group;
    (1..=12).contains(&g) || is_f_block(z) || matches!(z, 13 | 31 | 49 | 50 | 81 | 82 | 83 | 84)
}

/// Bonding capacities used to fill implicit hydrogens (empty: never gets implicit H).
pub fn valences(z: u16) -> &'static [u8] {
    if z >= CUSTOM_BASE {
        return custom::valence_slice(z);
    }
    match z {
        1 => &[1],
        5 => &[3],
        6 => &[4],
        7 => &[3, 5],
        8 => &[2],
        9 => &[1],
        14 => &[4],
        15 => &[3, 5],
        16 => &[2, 4, 6],
        17 | 35 | 53 => &[1, 3, 5, 7],
        32 => &[4],
        33 => &[3, 5],
        34 => &[2, 4, 6],
        _ => &[],
    }
}

/// Valence-shell electron count used for lone-pair bookkeeping.
pub fn valence_electrons(z: u16) -> i32 {
    if z >= CUSTOM_BASE {
        return custom::lookup(z).map(|c| c.valence as i32 + 2 * c.lone_pairs as i32).unwrap_or(0);
    }
    if z == 2 {
        return 2;
    }
    if is_f_block(z) {
        return 3;
    }
    let g = el(z).group as i32;
    if g >= 13 {
        g - 10
    } else {
        g
    }
}

/// Lennard-Jones parameters (r_min distance in angstrom, well depth in kcal/mol), UFF values
/// for the common elements and a radius-derived fallback elsewhere.
pub fn vdw_params(z: u16) -> (f64, f64) {
    match z {
        1 => (2.886, 0.044),
        2 => (2.362, 0.056),
        3 => (2.451, 0.025),
        5 => (4.083, 0.180),
        6 => (3.851, 0.105),
        7 => (3.660, 0.069),
        8 => (3.500, 0.060),
        9 => (3.364, 0.050),
        10 => (3.243, 0.042),
        11 => (2.983, 0.030),
        12 => (3.021, 0.111),
        13 => (4.499, 0.505),
        14 => (4.295, 0.402),
        15 => (4.147, 0.305),
        16 => (4.035, 0.274),
        17 => (3.947, 0.227),
        18 => (3.868, 0.185),
        19 => (3.812, 0.035),
        20 => (3.399, 0.238),
        26 => (2.912, 0.013),
        27 => (2.872, 0.014),
        28 => (2.834, 0.015),
        29 => (3.495, 0.005),
        30 => (2.763, 0.124),
        35 => (4.189, 0.251),
        36 => (4.141, 0.220),
        46 => (2.899, 0.048),
        47 => (3.148, 0.036),
        53 => (4.500, 0.339),
        54 => (4.404, 0.332),
        78 => (2.754, 0.080),
        79 => (3.293, 0.039),
        _ => {
            if is_metal(z) {
                (3.0, 0.03)
            } else {
                (2.0 * el(z).rvdw + 0.3, 0.2)
            }
        }
    }
}

/// JSON table consumed once by the renderer and the periodic-table dock.
pub fn table_json() -> String {
    let mut s = String::from("[");
    let mut first = true;
    let mut push = |e: El, custom: bool, metal: bool, s: &mut String| {
        if !first {
            s.push(',');
        }
        first = false;
        s.push_str(&format!(
            "{{\"z\":{},\"sym\":\"{}\",\"name\":\"{}\",\"mass\":{},\"en\":{},\"rcov\":{},\"rvdw\":{},\"group\":{},\"period\":{},\"color\":{},\"custom\":{},\"metal\":{}}}",
            e.z, e.sym, e.name, e.mass, e.en, e.rcov, e.rvdw, e.group, e.period, e.color, custom, metal
        ));
    };
    for z in 0..=MAX_Z {
        push(el(z), false, is_metal(z), &mut s);
    }
    for c in custom::all() {
        push(c.el, true, c.metal, &mut s);
    }
    s.push(']');
    s
}
