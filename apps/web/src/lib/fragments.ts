// Building blocks for the dock. Each is an attachment SMILES: `*` marks the atom that bonds
// to the molecule.

export interface Fragment {
  name: string;
  smiles: string;
  formula: string;
}

export const FRAGMENTS: { group: string; items: Fragment[] }[] = [
  {
    group: "Carbon groups",
    items: [
      { name: "Methyl", smiles: "*C", formula: "CH3" },
      { name: "Ethyl", smiles: "*CC", formula: "C2H5" },
      { name: "Isopropyl", smiles: "*C(C)C", formula: "CH(CH3)2" },
      { name: "tert-Butyl", smiles: "*C(C)(C)C", formula: "C(CH3)3" },
      { name: "Vinyl", smiles: "*C=C", formula: "CH=CH2" },
      { name: "Ethynyl", smiles: "*C#C", formula: "C≡CH" },
      { name: "Phenyl", smiles: "*c1ccccc1", formula: "C6H5" },
    ],
  },
  {
    group: "Functional groups",
    items: [
      { name: "Hydroxyl", smiles: "*O", formula: "OH" },
      { name: "Amine", smiles: "*N", formula: "NH2" },
      { name: "Carboxyl", smiles: "*C(=O)O", formula: "COOH" },
      { name: "Aldehyde", smiles: "*C=O", formula: "CHO" },
      { name: "Acetyl", smiles: "*C(C)=O", formula: "COCH3" },
      { name: "Methoxy", smiles: "*OC", formula: "OCH3" },
      { name: "Nitrile", smiles: "*C#N", formula: "CN" },
      { name: "Nitro", smiles: "*[N+](=O)[O-]", formula: "NO2" },
      { name: "Thiol", smiles: "*S", formula: "SH" },
    ],
  },
  {
    group: "Ligands for metals",
    items: [
      { name: "Chloro", smiles: "*Cl", formula: "Cl" },
      { name: "Ammine", smiles: "*[NH3]", formula: "NH3" },
      { name: "Aqua", smiles: "*[OH2]", formula: "OH2" },
      { name: "Cyano", smiles: "*C#N", formula: "CN" },
      { name: "Carbonyl", smiles: "*C#O", formula: "CO" },
      { name: "Trimethylphosphine", smiles: "*[P](C)(C)C", formula: "P(CH3)3" },
    ],
  },
];

/** Elements offered on the dock without opening the periodic table. */
export const QUICK_ELEMENTS = [1, 6, 7, 8, 9, 15, 16, 17, 35, 53, 14, 5, 26, 27, 28, 29, 46, 78];

export const RINGS: { name: string; n: number; aromatic: boolean }[] = [
  { name: "Cyclopropane", n: 3, aromatic: false },
  { name: "Cyclobutane", n: 4, aromatic: false },
  { name: "Cyclopentane", n: 5, aromatic: false },
  { name: "Cyclohexane", n: 6, aromatic: false },
  { name: "Benzene", n: 6, aromatic: true },
  { name: "Cycloheptane", n: 7, aromatic: false },
];
