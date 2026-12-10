//! Chemical Atlas: standard molecules, inorganic complexes, named reactions and physical
//! constants. Every molecule carries its expected formula so the catalogue can be
//! verified against the SMILES parser in tests.

pub struct Entry {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub smiles: &'static str,
    pub formula: &'static str,
    pub note: &'static str,
}

pub struct Reaction {
    pub id: &'static str,
    pub name: &'static str,
    pub class: &'static str,
    pub reactants: &'static str,
    pub products: &'static str,
    pub note: &'static str,
}

pub struct Constant {
    pub name: &'static str,
    pub symbol: &'static str,
    pub value: &'static str,
    pub unit: &'static str,
}

const fn e(id: &'static str, name: &'static str, category: &'static str, smiles: &'static str, formula: &'static str, note: &'static str) -> Entry {
    Entry { id, name, category, smiles, formula, note }
}

pub static ENTRIES: &[Entry] = &[
    // small molecules
    e("water", "Water", "Basics", "O", "H2O", "Bent, two lone pairs on oxygen."),
    e("ammonia", "Ammonia", "Basics", "N", "H3N", "Trigonal pyramid with one lone pair."),
    e("methane", "Methane", "Basics", "C", "CH4", "The reference tetrahedron."),
    e("ethane", "Ethane", "Basics", "CC", "C2H6", "Twist the C-C bond to feel the 3 kcal/mol barrier."),
    e("ethene", "Ethene", "Basics", "C=C", "C2H4", "Planar; the double bond does not rotate."),
    e("ethyne", "Ethyne", "Basics", "C#C", "C2H2", "Linear sp carbons."),
    e("co2", "Carbon dioxide", "Basics", "O=C=O", "CO2", "Linear, no net dipole."),
    e("hcn", "Hydrogen cyanide", "Basics", "C#N", "CHN", "Linear."),
    e("formaldehyde", "Formaldehyde", "Basics", "C=O", "CH2O", "Trigonal planar carbonyl."),
    e("ethanol", "Ethanol", "Basics", "CCO", "C2H6O", ""),
    e("acetic-acid", "Acetic acid", "Basics", "CC(=O)O", "C2H4O2", ""),
    e("acetone", "Acetone", "Basics", "CC(C)=O", "C3H6O", ""),
    e("urea", "Urea", "Basics", "NC(N)=O", "CH4N2O", "Both nitrogens are flattened by conjugation."),
    e("h2o2", "Hydrogen peroxide", "Basics", "OO", "H2O2", "Skewed, not planar."),
    e("ozone", "Ozone", "Basics", "[O-][O+]=O", "O3", "Bent."),
    e("chloroform", "Chloroform", "Basics", "ClC(Cl)Cl", "CHCl3", ""),
    e("dmso", "Dimethyl sulfoxide", "Basics", "CS(C)=O", "C2H6OS", "Pyramidal sulfur with a lone pair."),
    e("sulfuric-acid", "Sulfuric acid", "Basics", "OS(=O)(=O)O", "H2O4S", "Tetrahedral sulfur."),
    e("nitric-acid", "Nitric acid", "Basics", "O[N+](=O)[O-]", "HNO3", "Planar nitrogen."),
    e("phosphoric-acid", "Phosphoric acid", "Basics", "OP(=O)(O)O", "H3O4P", ""),
    // conformations
    e("butane", "Butane", "Conformations", "CCCC", "C4H10", "Anti versus gauche: twist the middle bond."),
    e("isobutane", "Isobutane", "Conformations", "CC(C)C", "C4H10", ""),
    e("neopentane", "Neopentane", "Conformations", "CC(C)(C)C", "C5H12", ""),
    e("dimethylbutane", "2,2-Dimethylbutane", "Conformations", "CCC(C)(C)C", "C6H14", "Ethane with one hydrogen swapped for tert-butyl."),
    e("cyclopropane", "Cyclopropane", "Conformations", "C1CC1", "C3H6", "60 degree angles: pure angle strain."),
    e("cyclobutane", "Cyclobutane", "Conformations", "C1CCC1", "C4H8", ""),
    e("cyclopentane", "Cyclopentane", "Conformations", "C1CCCC1", "C5H10", "Envelope."),
    e("thf", "Tetrahydrofuran", "Conformations", "C1CCOC1", "C4H8O", "A cyclic ether. The ring puckers to keep its CH2 groups staggered."),
    e("cyclohexane", "Cyclohexane", "Conformations", "C1CCCCC1", "C6H12", "Folds from a flat hexagon into the chair. Try a ring flip."),
    e("methylcyclohexane", "Methylcyclohexane", "Conformations", "CC1CCCCC1", "C7H14", "Ring-flip it: equatorial methyl is lower in energy."),
    e("tbu-cyclohexane", "tert-Butylcyclohexane", "Conformations", "CC(C)(C)C1CCCCC1", "C10H20", "The group that locks a chair."),
    e("decalin", "Decalin", "Conformations", "C1CCC2CCCCC2C1", "C10H18", "Two fused chairs."),
    e("norbornane", "Norbornane", "Conformations", "C1CC2CCC1C2", "C7H12", "Bridged bicycle."),
    e("adamantane", "Adamantane", "Conformations", "C1C2CC3CC1CC(C2)C3", "C10H16", "A diamond fragment: four fused chairs."),
    // aromatics and heterocycles
    e("benzene", "Benzene", "Aromatics", "c1ccccc1", "C6H6", "D6h. Open the orbital view for the pi system."),
    e("toluene", "Toluene", "Aromatics", "Cc1ccccc1", "C7H8", ""),
    e("phenol", "Phenol", "Aromatics", "Oc1ccccc1", "C6H6O", ""),
    e("aniline", "Aniline", "Aromatics", "Nc1ccccc1", "C6H7N", ""),
    e("naphthalene", "Naphthalene", "Aromatics", "c1ccc2ccccc2c1", "C10H8", ""),
    e("pyridine", "Pyridine", "Aromatics", "c1ccncc1", "C5H5N", ""),
    e("pyrrole", "Pyrrole", "Aromatics", "c1cc[nH]c1", "C4H5N", "The nitrogen lone pair is part of the aromatic sextet."),
    e("furan", "Furan", "Aromatics", "c1ccoc1", "C4H4O", ""),
    e("thiophene", "Thiophene", "Aromatics", "c1ccsc1", "C4H4S", ""),
    e("imidazole", "Imidazole", "Aromatics", "c1c[nH]cn1", "C3H4N2", ""),
    e("indole", "Indole", "Aromatics", "c1ccc2[nH]ccc2c1", "C8H7N", ""),
    e("butadiene", "1,3-Butadiene", "Aromatics", "C=CC=C", "C4H6", "Four pi orbitals: view HOMO and LUMO."),
    e("tnt", "TNT", "Aromatics", "Cc1c(cc(cc1[N+](=O)[O-])[N+](=O)[O-])[N+](=O)[O-]", "C7H5N3O6", ""),
    // amino acids
    e("gly", "Glycine", "Amino acids", "NCC(=O)O", "C2H5NO2", "The only achiral amino acid."),
    e("ala", "L-Alanine", "Amino acids", "C[C@H](N)C(=O)O", "C3H7NO2", "(S)"),
    e("val", "L-Valine", "Amino acids", "CC(C)[C@H](N)C(=O)O", "C5H11NO2", "(S)"),
    e("leu", "L-Leucine", "Amino acids", "CC(C)C[C@H](N)C(=O)O", "C6H13NO2", "(S)"),
    e("ile", "L-Isoleucine", "Amino acids", "CC[C@H](C)[C@H](N)C(=O)O", "C6H13NO2", "(2S,3S)"),
    e("pro", "L-Proline", "Amino acids", "OC(=O)[C@@H]1CCCN1", "C5H9NO2", "(S)"),
    e("phe", "L-Phenylalanine", "Amino acids", "N[C@@H](Cc1ccccc1)C(=O)O", "C9H11NO2", "(S)"),
    e("trp", "L-Tryptophan", "Amino acids", "N[C@@H](Cc1c[nH]c2ccccc12)C(=O)O", "C11H12N2O2", "(S)"),
    e("met", "L-Methionine", "Amino acids", "CSCC[C@H](N)C(=O)O", "C5H11NO2S", "(S)"),
    e("ser", "L-Serine", "Amino acids", "N[C@@H](CO)C(=O)O", "C3H7NO3", "(S)"),
    e("thr", "L-Threonine", "Amino acids", "C[C@@H](O)[C@H](N)C(=O)O", "C4H9NO3", "(2S,3R)"),
    e("cys", "L-Cysteine", "Amino acids", "N[C@@H](CS)C(=O)O", "C3H7NO2S", "(R): sulfur outranks the carboxyl group."),
    e("tyr", "L-Tyrosine", "Amino acids", "N[C@@H](Cc1ccc(O)cc1)C(=O)O", "C9H11NO3", "(S)"),
    e("asn", "L-Asparagine", "Amino acids", "N[C@@H](CC(N)=O)C(=O)O", "C4H8N2O3", "(S)"),
    e("gln", "L-Glutamine", "Amino acids", "N[C@@H](CCC(N)=O)C(=O)O", "C5H10N2O3", "(S)"),
    e("asp", "L-Aspartic acid", "Amino acids", "N[C@@H](CC(=O)O)C(=O)O", "C4H7NO4", "(S)"),
    e("glu", "L-Glutamic acid", "Amino acids", "N[C@@H](CCC(=O)O)C(=O)O", "C5H9NO4", "(S)"),
    e("lys", "L-Lysine", "Amino acids", "NCCCC[C@H](N)C(=O)O", "C6H14N2O2", "(S)"),
    e("arg", "L-Arginine", "Amino acids", "N[C@@H](CCCNC(N)=N)C(=O)O", "C6H14N4O2", "(S)"),
    e("his", "L-Histidine", "Amino acids", "N[C@@H](Cc1c[nH]cn1)C(=O)O", "C6H9N3O2", "(S)"),
    // drugs and natural products
    e("aspirin", "Aspirin", "Drugs", "CC(=O)Oc1ccccc1C(=O)O", "C9H8O4", "Acetylsalicylic acid."),
    e("paracetamol", "Paracetamol", "Drugs", "CC(=O)Nc1ccc(O)cc1", "C8H9NO2", ""),
    e("ibuprofen", "Ibuprofen", "Drugs", "CC(C)Cc1ccc(cc1)C(C)C(=O)O", "C13H18O2", "One stereocentre; sold as the racemate."),
    e("caffeine", "Caffeine", "Drugs", "Cn1cnc2c1c(=O)n(C)c(=O)n2C", "C8H10N4O2", ""),
    e("nicotine", "Nicotine", "Drugs", "CN1CCC[C@H]1c1cccnc1", "C10H14N2", "(S)"),
    e("dopamine", "Dopamine", "Drugs", "NCCc1ccc(O)c(O)c1", "C8H11NO2", ""),
    e("serotonin", "Serotonin", "Drugs", "NCCc1c[nH]c2ccc(O)cc12", "C10H12N2O", ""),
    e("adrenaline", "Adrenaline", "Drugs", "CNC[C@H](O)c1ccc(O)c(O)c1", "C9H13NO3", "(R)"),
    e("lidocaine", "Lidocaine", "Drugs", "CCN(CC)CC(=O)Nc1c(C)cccc1C", "C14H22N2O", ""),
    e("metformin", "Metformin", "Drugs", "CN(C)C(=N)NC(N)=N", "C4H11N5", ""),
    e("penicillin-g", "Penicillin G", "Drugs", "CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O", "C16H18N2O4S", "Strained four-membered beta-lactam."),
    e("glucose", "beta-D-Glucose", "Drugs", "OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O", "C6H12O6", "Every substituent equatorial on the chair."),
    e("lactic-acid", "L-Lactic acid", "Drugs", "C[C@H](O)C(=O)O", "C3H6O3", "(S)"),
    e("menthol", "Menthol", "Drugs", "CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O", "C10H20O", "Three stereocentres on one chair."),
    e("vanillin", "Vanillin", "Drugs", "COc1cc(C=O)ccc1O", "C8H8O3", ""),
    e("capsaicin", "Capsaicin", "Drugs", "COc1cc(CNC(=O)CCCC/C=C/C(C)C)ccc1O", "C18H27NO3", "E alkene in the tail."),
    e("cholesterol", "Cholesterol", "Drugs", "C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CC[C@H]3[C@H]2CC=C4[C@@]3(CC[C@@H](C4)O)C)C", "C27H46O", "Four fused rings, eight stereocentres."),
    // main-group inorganic
    e("bf3", "Boron trifluoride", "Main group", "FB(F)F", "BF3", "Trigonal planar, D3h."),
    e("pcl5", "Phosphorus pentachloride", "Main group", "ClP(Cl)(Cl)(Cl)Cl", "Cl5P", "Trigonal bipyramid."),
    e("sf4", "Sulfur tetrafluoride", "Main group", "FS(F)(F)F", "F4S", "See-saw: the lone pair takes an equatorial site."),
    e("clf3", "Chlorine trifluoride", "Main group", "FCl(F)F", "ClF3", "T-shaped."),
    e("sf6", "Sulfur hexafluoride", "Main group", "FS(F)(F)(F)(F)F", "F6S", "Octahedral, Oh."),
    e("brf5", "Bromine pentafluoride", "Main group", "FBr(F)(F)(F)F", "BrF5", "Square pyramid."),
    e("xef2", "Xenon difluoride", "Main group", "F[Xe]F", "F2Xe", "Linear: three equatorial lone pairs."),
    e("xef4", "Xenon tetrafluoride", "Main group", "F[Xe](F)(F)F", "F4Xe", "Square planar: two lone pairs trans."),
    e("if7", "Iodine heptafluoride", "Main group", "FI(F)(F)(F)(F)(F)F", "F7I", "Pentagonal bipyramid."),
    e("so2", "Sulfur dioxide", "Main group", "O=S=O", "O2S", "Bent."),
    e("so3", "Sulfur trioxide", "Main group", "O=S(=O)=O", "O3S", "Trigonal planar."),
    e("ammonium", "Ammonium", "Main group", "[NH4+]", "H4N", "Tetrahedral cation."),
    e("ammonia-borane", "Ammonia borane", "Main group", "[NH3+][BH3-]", "BH6N", "A dative N to B bond."),
    // coordination chemistry
    e("ptcl4", "Tetrachloroplatinate(II)", "Complexes", "Cl[Pt-2](Cl)(Cl)Cl", "Cl4Pt", "d8, square planar, D4h."),
    e("cisplatin", "Cisplatin", "Complexes", "[NH3][Pt]([NH3])(Cl)Cl", "Cl2H6N2Pt", "cis: the two ammines sit side by side."),
    e("transplatin", "Transplatin", "Complexes", "[NH3][Pt](Cl)([NH3])Cl", "Cl2H6N2Pt", "trans isomer: clinically inactive."),
    e("cu-nh3-4", "Tetraamminecopper(II)", "Complexes", "[NH3][Cu+2]([NH3])([NH3])[NH3]", "CuH12N4", "d9, square planar."),
    e("zn-nh3-4", "Tetraamminezinc(II)", "Complexes", "[NH3][Zn+2]([NH3])([NH3])[NH3]", "H12N4Zn", "d10, tetrahedral."),
    e("fecl4", "Tetrachloroferrate(III)", "Complexes", "Cl[Fe-](Cl)(Cl)Cl", "Cl4Fe", "d5 high spin, tetrahedral."),
    e("ticl4", "Titanium tetrachloride", "Complexes", "Cl[Ti](Cl)(Cl)Cl", "Cl4Ti", "d0, tetrahedral."),
    e("permanganate", "Permanganate", "Complexes", "[O-][Mn](=O)(=O)=O", "MnO4", "Mn(VII), d0, tetrahedral."),
    e("nico4", "Nickel tetracarbonyl", "Complexes", "O#C[Ni](C#O)(C#O)C#O", "C4NiO4", "d10, tetrahedral."),
    e("feco5", "Iron pentacarbonyl", "Complexes", "O#C[Fe](C#O)(C#O)(C#O)C#O", "C5FeO5", "Trigonal bipyramid."),
    e("crco6", "Chromium hexacarbonyl", "Complexes", "O#C[Cr](C#O)(C#O)(C#O)(C#O)C#O", "C6CrO6", "d6, octahedral."),
    e("co-nh3-6", "Hexaamminecobalt(III)", "Complexes", "[NH3][Co+3]([NH3])([NH3])([NH3])([NH3])[NH3]", "CoH18N6", "d6 low spin, octahedral."),
    e("fe-h2o-6", "Hexaaquairon(II)", "Complexes", "[OH2][Fe+2]([OH2])([OH2])([OH2])([OH2])[OH2]", "FeH12O6", "d6 high spin: weak-field water."),
    e("ferrocyanide", "Hexacyanoferrate(II)", "Complexes", "N#C[Fe-4](C#N)(C#N)(C#N)(C#N)C#N", "C6FeN6", "d6 low spin: strong-field cyanide."),
    e("wilkinson", "Wilkinson's catalyst", "Complexes", "Cl[Rh]([P](c1ccccc1)(c1ccccc1)c1ccccc1)([P](c1ccccc1)(c1ccccc1)c1ccccc1)[P](c1ccccc1)(c1ccccc1)c1ccccc1", "C54H45ClP3Rh", "Rh(I), d8, square planar hydrogenation catalyst."),
    e("grignard", "Methylmagnesium bromide", "Complexes", "C[Mg]Br", "CH3BrMg", "A Grignard reagent."),
];

pub static REACTIONS: &[Reaction] = &[
    Reaction {
        id: "sn2",
        name: "SN2 substitution",
        class: "Substitution",
        reactants: "[OH-].C[C@H](Br)CC",
        products: "C[C@@H](O)CC.[Br-]",
        note: "Hydroxide attacks (S)-2-bromobutane from the back. Draw a curly arrow from O to the C-Br carbon: the centre inverts to (R).",
    },
    Reaction {
        id: "e2",
        name: "E2 elimination",
        class: "Elimination",
        reactants: "CC[O-].CC(C)(C)Br",
        products: "CC(C)=C.CCO.[Br-]",
        note: "A base removes the proton anti to the leaving group in one step.",
    },
    Reaction {
        id: "diels-alder",
        name: "Diels-Alder cycloaddition",
        class: "Pericyclic",
        reactants: "C=CC=C.C=C",
        products: "C1=CCCCC1",
        note: "A diene and a dienophile close a six-membered ring in one concerted step.",
    },
    Reaction {
        id: "fischer",
        name: "Fischer esterification",
        class: "Acyl substitution",
        reactants: "CC(=O)O.OCC",
        products: "CC(=O)OCC.O",
        note: "Acid-catalysed: the alcohol adds to the carbonyl, then water leaves.",
    },
    Reaction {
        id: "aldol",
        name: "Aldol addition",
        class: "Carbonyl",
        reactants: "CC=O.CC=O",
        products: "CC(O)CC=O",
        note: "An enolate carbon attacks a second carbonyl.",
    },
    Reaction {
        id: "grignard-addition",
        name: "Grignard addition",
        class: "Carbonyl",
        reactants: "C[Mg]Br.CC(C)=O",
        products: "CC(C)(C)O[Mg]Br",
        note: "The carbanion-like methyl adds to acetone; workup gives tert-butanol.",
    },
    Reaction {
        id: "wittig",
        name: "Wittig olefination",
        class: "Carbonyl",
        reactants: "C=P(c1ccccc1)(c1ccccc1)c1ccccc1.O=Cc1ccccc1",
        products: "C=Cc1ccccc1.O=P(c1ccccc1)(c1ccccc1)c1ccccc1",
        note: "A phosphorus ylide turns a carbonyl into an alkene.",
    },
    Reaction {
        id: "friedel-crafts",
        name: "Friedel-Crafts acylation",
        class: "Aromatic substitution",
        reactants: "c1ccccc1.CC(=O)Cl",
        products: "CC(=O)c1ccccc1.Cl",
        note: "An acylium ion substitutes a ring hydrogen (AlCl3 catalyst).",
    },
    Reaction {
        id: "nitration",
        name: "Nitration of benzene",
        class: "Aromatic substitution",
        reactants: "c1ccccc1.O[N+](=O)[O-]",
        products: "[O-][N+](=O)c1ccccc1.O",
        note: "The nitronium ion is the electrophile.",
    },
    Reaction {
        id: "williamson",
        name: "Williamson ether synthesis",
        class: "Substitution",
        reactants: "CC[O-].CI",
        products: "CCOC.[I-]",
        note: "An alkoxide displaces iodide: another SN2.",
    },
    Reaction {
        id: "suzuki",
        name: "Suzuki coupling",
        class: "Cross-coupling",
        reactants: "OB(O)c1ccccc1.Brc1ccccc1",
        products: "c1ccc(cc1)-c1ccccc1.OB(O)Br",
        note: "Palladium joins two aryl groups from a boronic acid and a halide.",
    },
    Reaction {
        id: "hydrogenation",
        name: "Alkene hydrogenation",
        class: "Addition",
        reactants: "C=C.[H][H]",
        products: "CC",
        note: "H2 adds across the double bond on a metal surface.",
    },
    Reaction {
        id: "haber",
        name: "Haber-Bosch process",
        class: "Industrial",
        reactants: "N#N.[H][H].[H][H].[H][H]",
        products: "N.N",
        note: "Nitrogen fixation over an iron catalyst.",
    },
];

pub static CONSTANTS: &[Constant] = &[
    Constant { name: "Avogadro constant", symbol: "N_A", value: "6.02214076e23", unit: "1/mol" },
    Constant { name: "Gas constant", symbol: "R", value: "8.314462618", unit: "J/(mol K)" },
    Constant { name: "Boltzmann constant", symbol: "k_B", value: "1.380649e-23", unit: "J/K" },
    Constant { name: "Planck constant", symbol: "h", value: "6.62607015e-34", unit: "J s" },
    Constant { name: "Speed of light", symbol: "c", value: "2.99792458e8", unit: "m/s" },
    Constant { name: "Elementary charge", symbol: "e", value: "1.602176634e-19", unit: "C" },
    Constant { name: "Faraday constant", symbol: "F", value: "96485.33212", unit: "C/mol" },
    Constant { name: "Bohr radius", symbol: "a_0", value: "0.529177", unit: "angstrom" },
    Constant { name: "Hartree energy", symbol: "E_h", value: "627.5095", unit: "kcal/mol" },
    Constant { name: "Atomic mass unit", symbol: "u", value: "1.66053907e-27", unit: "kg" },
    Constant { name: "Debye", symbol: "D", value: "0.208194", unit: "e angstrom" },
    Constant { name: "Tetrahedral angle", symbol: "theta_tet", value: "109.4712", unit: "degrees" },
];

pub fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            c if (c as u32) < 0x20 => {}
            c => o.push(c),
        }
    }
    o
}

/// Search the atlas (case-insensitive, every word must match somewhere). An empty query
/// returns everything. Result is a JSON object {molecules, reactions, constants}.
pub fn search_json(query: &str) -> String {
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(|s| s.to_string()).collect();
    let hit = |fields: &[&str]| {
        let hay = fields.join(" ").to_lowercase();
        words.iter().all(|w| hay.contains(w.as_str()))
    };
    let mut s = String::from("{\"molecules\":[");
    let mut first = true;
    for x in ENTRIES {
        if !hit(&[x.name, x.category, x.formula, x.note, x.id]) {
            continue;
        }
        if !first {
            s.push(',');
        }
        first = false;
        s.push_str(&format!(
            "{{\"id\":\"{}\",\"name\":\"{}\",\"category\":\"{}\",\"smiles\":\"{}\",\"formula\":\"{}\",\"note\":\"{}\"}}",
            x.id,
            esc(x.name),
            x.category,
            esc(x.smiles),
            x.formula,
            esc(x.note)
        ));
    }
    s.push_str("],\"reactions\":[");
    first = true;
    for x in REACTIONS {
        if !hit(&[x.name, x.class, x.note, x.id, "reaction"]) {
            continue;
        }
        if !first {
            s.push(',');
        }
        first = false;
        s.push_str(&format!(
            "{{\"id\":\"{}\",\"name\":\"{}\",\"class\":\"{}\",\"reactants\":\"{}\",\"products\":\"{}\",\"note\":\"{}\"}}",
            x.id,
            esc(x.name),
            x.class,
            esc(x.reactants),
            esc(x.products),
            esc(x.note)
        ));
    }
    s.push_str("],\"constants\":[");
    first = true;
    for x in CONSTANTS {
        if !hit(&[x.name, x.symbol, x.unit, "constant"]) {
            continue;
        }
        if !first {
            s.push(',');
        }
        first = false;
        s.push_str(&format!(
            "{{\"name\":\"{}\",\"symbol\":\"{}\",\"value\":\"{}\",\"unit\":\"{}\"}}",
            x.name, x.symbol, x.value, x.unit
        ));
    }
    s.push_str("]}");
    s
}
