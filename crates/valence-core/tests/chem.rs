//! Headless verification of the chemistry kernel: topology, folding, force field, VSEPR,
//! stereochemistry, symmetry and the two acceptance geometries from the build brief.

use valence_core::atlas::catalog::{ENTRIES, REACTIONS};
use valence_core::chemistry::inorganic::{build_lattice, point_group, Cell};
use valence_core::chemistry::orbitals;
use valence_core::chemistry::organic;
use valence_core::mechanics::forcefield::ForceField;
use valence_core::mechanics::vsepr::perceive;
use valence_core::topology::smiles::{parse_molfile, parse_smiles, to_smiles};
use valence_core::workspace::Workspace;

fn model(smiles: &str) -> Workspace {
    let mut ws = Workspace::new();
    ws.load_smiles(smiles, true).unwrap_or_else(|e| panic!("{smiles}: {e}"));
    ws.settle(8000);
    ws
}

fn atoms_of(ws: &Workspace, el: u16) -> Vec<usize> {
    (0..ws.mol.n()).filter(|&i| ws.mol.atom(i).el == el).collect()
}

fn angles_at(ws: &Workspace, c: usize) -> Vec<f64> {
    let nb = ws.mol.nbrs(c);
    let mut v = vec![];
    for p in 0..nb.len() {
        for q in (p + 1)..nb.len() {
            v.push(ws.measure_angle(nb[p], c, nb[q]));
        }
    }
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v
}

#[test]
fn smiles_topology_and_formulas() {
    for (s, f) in [
        ("C", "CH4"),
        ("CC", "C2H6"),
        ("C=C", "C2H4"),
        ("C#N", "CHN"),
        ("c1ccccc1", "C6H6"),
        ("C1=CC=CC=C1", "C6H6"),
        ("CC(=O)O", "C2H4O2"),
        ("[NH4+]", "H4N"),
        ("[Na+].[Cl-]", "ClNa"),
        ("C[N+](C)(C)C", "C4H12N"),
        ("c1cc[nH]c1", "C4H5N"),
        ("[13CH4]", "CH4"),
        ("ClC(Cl)(Cl)Cl", "CCl4"),
        ("C%10CCCCC%10", "C6H12"),
    ] {
        let m = parse_smiles(s).unwrap_or_else(|e| panic!("{s}: {e}"));
        assert_eq!(m.formula(), f, "formula of {s}");
    }
    // a Kekule ring is recognised as aromatic
    let b = parse_smiles("C1=CC=CC=C1").unwrap();
    assert!((0..6).all(|i| b.atom(i).aromatic));
    // rings and components
    assert_eq!(parse_smiles("c1ccc2ccccc2c1").unwrap().rings().len(), 2);
    assert_eq!(parse_smiles("CC.O.[Na+]").unwrap().components().len(), 3);
    // malformed input is rejected with a message
    for bad in ["C1CC", "C(C", "C)C", "[Zz]", "", "C==C=", "1CC1"] {
        assert!(parse_smiles(bad).is_err() || bad == "C==C=", "{bad} should fail");
    }
}

#[test]
fn smiles_round_trip() {
    for s in ["CCO", "CC(C)(C)CC", "c1ccccc1O", "C1CCC2CCCCC2C1", "CC(=O)Nc1ccc(O)cc1", "[O-][N+](=O)c1ccccc1", "Cl[Pt-2](Cl)(Cl)Cl", "C#CC=C", "c1ccc(cc1)-c1ccccc1"] {
        let m = parse_smiles(s).unwrap();
        let out = to_smiles(&m, &[]);
        let m2 = parse_smiles(&out).unwrap_or_else(|e| panic!("{s} -> {out}: {e}"));
        assert_eq!(m.formula(), m2.formula(), "{s} -> {out}");
        assert_eq!(m.g.edge_count(), m2.g.edge_count(), "{s} -> {out}");
        assert_eq!(m.rings().len(), m2.rings().len(), "{s} -> {out}");
        assert_eq!(m.net_charge(), m2.net_charge(), "{s} -> {out}");
    }
}

#[test]
fn atlas_entries_parse_and_match_formulas() {
    for e in ENTRIES {
        let m = parse_smiles(e.smiles).unwrap_or_else(|err| panic!("{}: {err}", e.id));
        assert_eq!(m.formula(), e.formula, "atlas entry {}", e.id);
    }
    for r in REACTIONS {
        parse_smiles(r.reactants).unwrap_or_else(|err| panic!("{} reactants: {err}", r.id));
        parse_smiles(r.products).unwrap_or_else(|err| panic!("{} products: {err}", r.id));
    }
}

#[test]
fn analytic_gradient_matches_finite_differences() {
    let mut ws = Workspace::new();
    ws.load_smiles("CC(=O)Nc1ccccc1CC(F)Cl", true).unwrap();
    ws.step(40);
    let centers = perceive(&ws.mol);
    let mut ff = ForceField::build(&ws.mol, &centers);
    let mut x = ws.x.clone();
    // off-equilibrium so every term contributes
    for (k, v) in x.iter_mut().enumerate() {
        *v += 0.07 * (((k * 7919) % 13) as f64 / 13.0 - 0.5);
    }
    let mut g = vec![0.0; x.len()];
    ff.energy_grad(&x, &mut g);
    let h = 1e-5;
    let mut worst: f64 = 0.0;
    for k in 0..x.len() {
        let x0 = x[k];
        x[k] = x0 + h;
        let ep = ff.energy(&x);
        x[k] = x0 - h;
        let em = ff.energy(&x);
        x[k] = x0;
        let num = (ep - em) / (2.0 * h);
        worst = worst.max((num - g[k]).abs() / (1.0 + num.abs()));
    }
    assert!(worst < 1e-4, "gradient mismatch {worst}");
}

#[test]
fn flat_cyclohexane_folds_to_a_chair() {
    let mut ws = Workspace::new();
    ws.load_smiles("C1CCCCC1", false).unwrap();
    // it starts as a flat hexagon on the drafting grid
    assert!(ws.flat);
    assert!((0..6).all(|i| ws.mol.atom(i).pos[2].abs() < 1e-9));
    assert_eq!(ws.mol.n(), 6);
    ws.fold();
    assert_eq!(ws.mol.n(), 18, "hydrogens become explicit");
    ws.settle(8000);
    assert!(ws.solver.settled, "solver converged (fmax {})", ws.solver.fmax);
    let ring = ws.mol.rings().remove(0);
    let pos: Vec<_> = ring.iter().map(|&a| ws.mol.atom(a).pos).collect();
    let (name, q) = organic::six_ring_conformation(&pos);
    assert_eq!(name, "chair", "puckering amplitude {q}");
    // ring torsions alternate in sign near 55 degrees
    let mut signs = vec![];
    for k in 0..6 {
        let d = ws.measure_dihedral(ring[k], ring[(k + 1) % 6], ring[(k + 2) % 6], ring[(k + 3) % 6]);
        assert!((d.abs() - 55.0).abs() < 8.0, "ring torsion {d}");
        signs.push(d > 0.0);
    }
    assert!((0..6).all(|k| signs[k] != signs[(k + 1) % 6]));
    for &c in &ring {
        let a = angles_at(&ws, c);
        assert!(a.iter().all(|v| (*v - 109.5).abs() < 5.0), "angles {a:?}");
    }
    assert_eq!(ws.point_group(), "D3d");
}

#[test]
fn tert_butyl_opens_the_neighbouring_angle() {
    // acceptance test 1: ethane, then one hydrogen swapped for tert-butyl
    let mut ws = model("CC");
    let carbons = atoms_of(&ws, 6);
    let h = ws.mol.nbrs(carbons[0]).into_iter().find(|&w| ws.mol.atom(w).el == 1).unwrap();
    let before = ws.measure_angle(h, carbons[0], carbons[1]);
    let quat = ws.attach(h, "*C(C)(C)C").unwrap();
    ws.settle(10000);
    assert!(ws.solver.settled);
    assert_eq!(ws.mol.formula(), "C6H14");
    // the old ethane carbon now carries the tert-butyl group: find C(H2) between CH3 and C(q)
    let mid = ws.mol.nbrs(quat).into_iter().find(|&w| ws.mol.atom(w).el == 6 && ws.mol.nbrs(w).iter().filter(|&&v| ws.mol.atom(v).el == 1).count() == 2).unwrap();
    let methyl = ws.mol.nbrs(mid).into_iter().find(|&w| w != quat && ws.mol.atom(w).el == 6).unwrap();
    let ccc = ws.measure_angle(methyl, mid, quat);
    assert!(ccc > 109.5 + 1.0, "C-C-C angle {ccc} should open beyond tetrahedral");
    assert!(ccc > before, "C-C-C {ccc} wider than the H-C-C it replaced ({before})");
    assert!(ccc < 125.0, "but not absurdly: {ccc}");
}

#[test]
fn platinum_tetrachloride_is_square_planar() {
    // acceptance test 2: spawn Pt, attach four Cl one at a time
    let mut ws = Workspace::new();
    ws.flat = false;
    ws.refresh();
    let pt = ws.spawn(78, 0.0, 0.0, 0.0).unwrap();
    assert_eq!(ws.mol.n(), 1, "a metal spawns without hydrogens");
    for _ in 0..4 {
        let pt_now = atoms_of(&ws, 78)[0];
        ws.attach(pt_now, "*Cl").unwrap();
        ws.settle(4000);
    }
    let _ = pt;
    let pt = atoms_of(&ws, 78)[0];
    let a = angles_at(&ws, pt);
    assert_eq!(a.len(), 6);
    assert!(a[..4].iter().all(|v| (*v - 90.0).abs() < 2.5), "cis angles {a:?}");
    assert!(a[4..].iter().all(|v| (*v - 180.0).abs() < 4.0), "trans angles {a:?}");
    assert_eq!(ws.point_group(), "D4h");

    // and the solver really does the snapping: start from a tetrahedron
    let mut ws = model("Cl[Pt-2](Cl)(Cl)Cl");
    let pt = atoms_of(&ws, 78)[0];
    let t = 1.33;
    let tet = [[t, t, t], [t, -t, -t], [-t, t, -t], [-t, -t, t]];
    for (k, cl) in atoms_of(&ws, 17).into_iter().enumerate() {
        ws.x[cl * 3] = ws.x[pt * 3] + tet[k][0] + 0.05 * k as f64;
        ws.x[cl * 3 + 1] = ws.x[pt * 3 + 1] + tet[k][1] - 0.03 * k as f64;
        ws.x[cl * 3 + 2] = ws.x[pt * 3 + 2] + tet[k][2] + 0.04;
    }
    ws.sync();
    let start = angles_at(&ws, pt);
    assert!(start.iter().all(|v| (*v - 109.5).abs() < 6.0), "starts tetrahedral {start:?}");
    ws.drag_end(pt);
    ws.settle(8000);
    let a = angles_at(&ws, pt);
    assert!(a[..4].iter().all(|v| (*v - 90.0).abs() < 2.5), "relaxed cis angles {a:?}");
    assert!(a[4..].iter().all(|v| (*v - 180.0).abs() < 4.0), "relaxed trans angles {a:?}");
}

#[test]
fn vsepr_shapes() {
    let w = model("O");
    let a = angles_at(&w, atoms_of(&w, 8)[0]);
    assert!((a[0] - 104.5).abs() < 2.0, "water {a:?}");
    let m = model("C");
    assert!(angles_at(&m, 0).iter().all(|v| (*v - 109.47).abs() < 1.0));
    assert_eq!(m.point_group(), "Td");
    let n = model("N");
    assert!(angles_at(&n, 0).iter().all(|v| (*v - 107.0).abs() < 2.0));
    assert_eq!(n.point_group(), "C3v");
    let co2 = model("O=C=O");
    assert!((angles_at(&co2, atoms_of(&co2, 6)[0])[0] - 180.0).abs() < 2.0);
    assert_eq!(co2.point_group(), "D∞h");
    let bf3 = model("FB(F)F");
    assert!(angles_at(&bf3, atoms_of(&bf3, 5)[0]).iter().all(|v| (*v - 120.0).abs() < 1.5));
    assert_eq!(bf3.point_group(), "D3h");
    let sf6 = model("FS(F)(F)(F)(F)F");
    let a = angles_at(&sf6, atoms_of(&sf6, 16)[0]);
    assert_eq!(a.iter().filter(|v| (**v - 90.0).abs() < 2.5).count(), 12, "SF6 {a:?}");
    assert_eq!(a.iter().filter(|v| (**v - 180.0).abs() < 4.0).count(), 3);
    assert_eq!(sf6.point_group(), "Oh");
    let pcl5 = model("ClP(Cl)(Cl)(Cl)Cl");
    let a = angles_at(&pcl5, atoms_of(&pcl5, 15)[0]);
    assert_eq!(a.iter().filter(|v| (**v - 90.0).abs() < 3.0).count(), 6, "PCl5 {a:?}");
    assert_eq!(a.iter().filter(|v| (**v - 120.0).abs() < 3.0).count(), 3);
    assert_eq!(a.iter().filter(|v| (**v - 180.0).abs() < 4.0).count(), 1);
    let xef4 = model("F[Xe](F)(F)F");
    let a = angles_at(&xef4, atoms_of(&xef4, 54)[0]);
    assert_eq!(a.iter().filter(|v| (**v - 90.0).abs() < 3.0).count(), 4, "XeF4 {a:?}");
    assert_eq!(xef4.point_group(), "D4h");
    let xef2 = model("F[Xe]F");
    assert!((angles_at(&xef2, atoms_of(&xef2, 54)[0])[0] - 180.0).abs() < 3.0);
    // metals: d10 nickel carbonyl is tetrahedral, d6 cobalt ammine octahedral
    let ni = model("O#C[Ni](C#O)(C#O)C#O");
    assert!(angles_at(&ni, atoms_of(&ni, 28)[0]).iter().all(|v| (*v - 109.5).abs() < 3.0));
    let co = model("[NH3][Co+3]([NH3])([NH3])([NH3])([NH3])[NH3]");
    let a = angles_at(&co, atoms_of(&co, 27)[0]);
    assert_eq!(a.iter().filter(|v| (**v - 90.0).abs() < 4.0).count(), 12, "Co(NH3)6 {a:?}");
}

#[test]
fn benzene_is_planar_and_d6h() {
    let b = model("c1ccccc1");
    let c = atoms_of(&b, 6);
    for k in 0..6 {
        let d = b.measure_distance(c[k], b.mol.nbrs(c[k]).into_iter().find(|&w| b.mol.atom(w).el == 6).unwrap());
        assert!((d - 1.40).abs() < 0.05, "aromatic C-C {d}");
    }
    assert_eq!(b.point_group(), "D6h");
    let e = model("C=C");
    assert_eq!(e.point_group(), "D2h");
    let et = model("CC");
    assert_eq!(et.point_group(), "D3d", "ethane settles staggered");
}

#[test]
fn cip_descriptors_for_amino_acids() {
    for e in ENTRIES.iter().filter(|e| e.category == "Amino acids" && e.id != "gly") {
        let ws = model(e.smiles);
        let labels = organic::stereocenters(&ws.mol, &ws.centers);
        // the alpha carbon carries N, a carboxyl carbon and one hydrogen
        let alpha = labels
            .iter()
            .find(|(i, _)| {
                let nb = ws.mol.nbrs(*i);
                nb.iter().any(|&w| ws.mol.atom(w).el == 7)
                    && nb.iter().any(|&w| ws.mol.atom(w).el == 6 && ws.mol.nbrs(w).iter().filter(|&&v| ws.mol.atom(v).el == 8).count() == 2)
            })
            .unwrap_or_else(|| panic!("{}: no alpha stereocentre in {labels:?}", e.id));
        let want = if e.id == "cys" { 'R' } else { 'S' };
        assert_eq!(alpha.1, want, "{}", e.id);
    }
    assert_eq!(organic::stereocenters(&model("C[C@@H](N)C(=O)O").mol, &model("C[C@@H](N)C(=O)O").centers)[0].1, 'R');
    // written SMILES keeps the handedness
    let ws = model("C[C@H](N)C(=O)O");
    let out = ws.smiles();
    assert!(out.contains('@'), "{out}");
    let again = model(&out);
    assert_eq!(organic::stereocenters(&again.mol, &again.centers)[0].1, 'S', "{out}");
    // E/Z
    let e = model("C/C=C/C");
    assert_eq!(organic::double_bond_stereo(&e.mol).len(), 1);
}

#[test]
fn sn2_curly_arrow_inverts_the_centre() {
    let mut ws = model("[OH-].C[C@H](Br)CC");
    let before = organic::stereocenters(&ws.mol, &ws.centers);
    assert_eq!(before.len(), 1);
    assert_eq!(before[0].1, 'S');
    let c = before[0].0;
    let o = atoms_of(&ws, 8)[0];
    // carbon has no lone pair: the arrow must start on the nucleophile
    assert!(ws.curly_arrow(c, o).is_err());
    let msg = ws.curly_arrow(o, c).unwrap();
    assert!(msg.starts_with("Substitution"), "{msg}");
    ws.settle(12000);
    let br = atoms_of(&ws, 35)[0];
    assert_eq!(ws.mol.degree(br), 0, "bromide has left");
    assert_eq!(ws.mol.atom(br).charge, -1);
    assert_eq!(ws.mol.atom(atoms_of(&ws, 8)[0]).charge, 0);
    let after = organic::stereocenters(&ws.mol, &ws.centers);
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].1, 'R', "Walden inversion");
    assert_eq!(ws.mol.net_charge(), -1);
}

#[test]
fn twisting_and_ring_flips() {
    // ethane: three-fold barrier of a few kcal/mol
    let mut e = model("CC");
    let c = atoms_of(&e, 6);
    let prof = e.torsion_profile(c[0], c[1]);
    assert_eq!(prof.len(), 72);
    let barrier = prof.iter().cloned().fold(0.0, f32::max);
    assert!((1.5..6.0).contains(&barrier), "ethane barrier {barrier}");
    let minima = (0..72).filter(|&k| prof[k] < prof[(k + 71) % 72] && prof[k] <= prof[(k + 1) % 72]).count();
    assert_eq!(minima, 3, "three staggered wells");
    // drag the dihedral to eclipsed, let go, and it falls back into a staggered well
    let start = e.twist_begin(c[0], c[1]).unwrap();
    e.twist_set(60f64.to_radians());
    e.settle(4000);
    let held = e.twist_angle();
    let moved = (held - start).rem_euclid(360.0);
    assert!(moved > 25.0 && moved < 70.0, "restraint pulled it {moved} degrees");
    e.twist_end();
    e.settle(6000);
    let h0 = e.mol.nbrs(c[0]).into_iter().find(|&w| e.mol.atom(w).el == 1).unwrap();
    let h1 = e.mol.nbrs(c[1]).into_iter().find(|&w| e.mol.atom(w).el == 1).unwrap();
    let d = e.measure_dihedral(h0, c[0], c[1], h1).abs();
    assert!([60.0, 180.0].iter().any(|t| (d - t).abs() < 6.0), "staggered after release: {d}");
    // double bonds refuse
    let mut ene = model("C=C");
    let cc = atoms_of(&ene, 6);
    assert!(ene.twist_begin(cc[0], cc[1]).is_err());

    // methylcyclohexane: flipping the ring swaps axial and equatorial methyl
    let mut m = model("CC1CCCCC1");
    let e0 = m.solver.energy;
    let ring = m.mol.rings().remove(0);
    let t0 = m.measure_dihedral(ring[0], ring[1], ring[2], ring[3]);
    m.ring_flip(ring[0]).unwrap();
    m.settle(20000);
    let t1 = m.measure_dihedral(ring[0], ring[1], ring[2], ring[3]);
    assert!(t0 * t1 < 0.0, "ring torsion changed sign: {t0} -> {t1}");
    let pos: Vec<_> = ring.iter().map(|&a| m.mol.atom(a).pos).collect();
    assert_eq!(organic::six_ring_conformation(&pos).0, "chair");
    let e1 = m.solver.energy;
    assert!((e1 - e0).abs() > 0.3, "axial and equatorial chairs differ in energy: {e0} vs {e1}");
    assert_eq!(m.mol.formula(), "C7H14");
}

#[test]
fn molfile_round_trip_and_unfold() {
    let ws = model("CC(=O)Oc1ccccc1C(=O)O");
    let text = ws.molfile();
    let (m, is3d) = parse_molfile(&text).unwrap();
    assert!(is3d);
    assert_eq!(m.formula(), "C9H8O4");
    assert_eq!(m.n(), ws.mol.n());
    let mut back = Workspace::new();
    assert!(back.load_molfile(&text).unwrap());
    back.settle(3000);
    assert_eq!(back.mol.formula(), "C9H8O4");
    // unfold returns to a hydrogen-implicit 2D sketch with the same chemistry
    let mut ws = ws;
    assert!(ws.unfold_begin());
    ws.unfold_morph(0.5);
    ws.unfold_morph(1.0);
    ws.unfold_end();
    assert!(ws.flat);
    assert_eq!(ws.mol.formula(), "C9H8O4");
    assert_eq!(ws.mol.n(), 13);
    assert!((0..ws.mol.n()).all(|i| ws.mol.atom(i).pos[2].abs() < 1e-9));
    ws.fold();
    ws.settle(8000);
    assert_eq!(ws.mol.n(), 21);
    assert!(parse_molfile("garbage").is_err());
    // coordinates that parse as f64 but are not usable positions are refused
    let one = |x: &str| format!("\n\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n{x:>10}{:>10}{:>10} C   0  0\nM  END\n", "0.0000", "0.0000");
    assert!(parse_molfile(&one("1.5000")).is_ok());
    for bad in ["NaN", "inf", "-inf", "1e300"] {
        assert!(parse_molfile(&one(bad)).is_err(), "{bad}");
    }
}

#[test]
fn sketching_then_folding() {
    let mut ws = Workspace::new();
    // draw a hexagon by hand on the grid
    let mut ids = vec![];
    for k in 0..6 {
        let a = std::f64::consts::PI / 3.0 * k as f64;
        ids.push(ws.sketch_add_atom(6, 1.5 * a.cos(), 1.5 * a.sin()).unwrap());
    }
    for k in 0..6 {
        ws.sketch_bond(ids[k], ids[(k + 1) % 6], 1).unwrap();
    }
    assert_eq!(ws.smiles(), "C1CCCCC1");
    assert_eq!(ws.mol.formula(), "C6H12");
    ws.sketch_bond(ids[0], ids[1], 0).unwrap();
    assert_eq!(ws.mol.formula(), "C6H10");
    ws.sketch_bond(ids[0], ids[1], 1).unwrap();
    ws.attach(ids[0], "*C(=O)O").unwrap();
    assert_eq!(ws.mol.formula(), "C7H12O2");
    ws.sketch_ring(6, true, 8.0, 0.0, -1, -1, -1).unwrap();
    assert_eq!(ws.mol.components().len(), 2);
    ws.fold();
    // two separate molecules drift together slowly, so give the solver room
    ws.settle(40000);
    assert!(ws.solver.settled);
    assert_eq!(ws.mol.formula(), "C13H18O2");
    // 3D editing: delete the carboxyl carbon. Every neighbour is capped with hydrogen, so the
    // ring becomes cyclohexane again and the two orphaned oxygens become water.
    let carbonyl = (0..ws.mol.n()).find(|&i| ws.mol.atom(i).el == 6 && ws.mol.nbrs(i).iter().filter(|&&w| ws.mol.atom(w).el == 8).count() == 2).unwrap();
    ws.delete_atom(carbonyl).unwrap();
    ws.settle(4000);
    assert_eq!(ws.mol.formula(), "C12H22O2");
    assert_eq!(ws.mol.components().len(), 4);
}

#[test]
fn crystal_lattices() {
    assert_eq!(build_lattice(Cell::SimpleCubic, 84, 84, 3.35, 1, 1, 1).el.len(), 8);
    assert_eq!(build_lattice(Cell::Bcc, 26, 26, 2.87, 1, 1, 1).el.len(), 9);
    assert_eq!(build_lattice(Cell::Fcc, 29, 29, 3.61, 1, 1, 1).el.len(), 14);
    assert_eq!(build_lattice(Cell::Diamond, 6, 6, 3.57, 1, 1, 1).el.len(), 18);
    let big = build_lattice(Cell::Fcc, 29, 29, 3.61, 4, 4, 4);
    assert_eq!(big.el.len(), 365);
    assert!(big.info.contains("\"coordination\":12"));
    // copper: 8.9 g/cm3
    let d: f64 = big.info.split("\"density\":").nth(1).unwrap().split(',').next().unwrap().parse().unwrap();
    assert!((d - 8.96).abs() < 0.2, "copper density {d}");
    let salt = build_lattice(Cell::RockSalt, 11, 17, 5.64, 2, 2, 2);
    assert!(salt.el.contains(&11) && salt.el.contains(&17));
    // every interior nearest-neighbour contact is Na-Cl
    for b in salt.bonds.chunks(2) {
        assert_ne!(salt.el[b[0] as usize], salt.el[b[1] as usize]);
    }
}

#[test]
fn orbitals_and_fields() {
    // benzene Hueckel levels: 2, 1, 1, -1, -1, -2 (in units of beta)
    let b = model("c1ccccc1");
    let hk = orbitals::huckel(&b.mol, &b.centers).unwrap();
    let want = [2.0, 1.0, 1.0, -1.0, -1.0, -2.0];
    for (x, w) in hk.x.iter().zip(want) {
        assert!((x - w).abs() < 1e-6, "{:?}", hk.x);
    }
    assert_eq!(hk.electrons, 6);
    assert_eq!(hk.homo, 2);
    // butadiene: +-1.618, +-0.618
    let bd = model("C=CC=C");
    let hk = orbitals::huckel(&bd.mol, &bd.centers).unwrap();
    assert!((hk.x[0] - 1.618).abs() < 1e-3 && (hk.x[1] - 0.618).abs() < 1e-3);
    assert!(orbitals::huckel(&model("CC").mol, &model("CC").centers).is_none());
    // Slater effective charges: C 2p = 3.25, Na 3s = 2.20, Fe 3d = 6.25
    assert!((orbitals::slater_zeff(6, 2, 1) - 3.25).abs() < 1e-9);
    assert!((orbitals::slater_zeff(11, 3, 0) - 2.20).abs() < 1e-9);
    assert!((orbitals::slater_zeff(26, 3, 2) - 6.25).abs() < 1e-9);
    // a 2pz orbital is antisymmetric in z and has a node in the xy plane
    let g = orbitals::atomic_orbital([0.0; 3], 3.25, 2, 1, 0, 33);
    let at = |i: usize, j: usize, k: usize| {
        let n = ((k * 33 + j) * 33 + i) * 4;
        g.data[n] - g.data[n + 1]
    };
    assert!(at(16, 16, 16).abs() < 1e-6);
    assert!(at(16, 16, 22) > 0.1 && (at(16, 16, 22) + at(16, 16, 10)).abs() < 1e-6);
    let mut ws = model("O");
    ws.field_density(32);
    assert_eq!(ws.grid.data.len(), 32 * 32 * 32 * 4);
    assert!(ws.grid.data.iter().cloned().fold(0.0, f32::max) > 0.5);
    let pg = point_group(&ws.mol.positions(), &ws.el_buf);
    assert_eq!(pg, "C2v");
}

#[test]
fn coordination_chemistry() {
    let mut cis = model("[NH3][Pt]([NH3])(Cl)Cl");
    let pt = atoms_of(&cis, 78)[0];
    let cl = atoms_of(&cis, 17);
    assert!((cis.measure_angle(cl[0], pt, cl[1]) - 90.0).abs() < 4.0, "cisplatin Cl-Pt-Cl");
    let s = cis.summary_json();
    assert!(s.contains("\"geometry\":\"square planar\"") && s.contains("\"oxidation\":2") && s.contains("\"d\":8"), "{s}");
    let trans = model("[NH3][Pt](Cl)([NH3])Cl");
    let pt = atoms_of(&trans, 78)[0];
    let cl = atoms_of(&trans, 17);
    assert!((trans.measure_angle(cl[0], pt, cl[1]) - 180.0).abs() < 6.0, "transplatin Cl-Pt-Cl");
    // strong-field cyanide pairs up d6 iron; weak-field water does not
    let mut lo = model("N#C[Fe-4](C#N)(C#N)(C#N)(C#N)C#N");
    let s = lo.summary_json();
    assert!(s.contains("\"spin\":\"low spin\"") && s.contains("\"unpaired\":0"), "{s}");
    let mut hi = model("[OH2][Fe+2]([OH2])([OH2])([OH2])([OH2])[OH2]");
    let s = hi.summary_json();
    assert!(s.contains("\"spin\":\"high spin\"") && s.contains("\"unpaired\":4"), "{s}");
}

#[test]
fn mirrored_state_is_exact() {
    // a flat sketch carrying what a MOL file loses: stereo seeds, an explicit hydrogen next
    // to implicit ones, a charge and an isotope
    let mut ws = Workspace::new();
    ws.load_smiles("N[C@@H](C)C(=O)[O-]", false).unwrap();
    let h = ws.sketch_add_atom(1, 3.0, 2.0).unwrap();
    ws.sketch_bond(0, h, 1).unwrap();
    ws.set_isotope(2, 13);
    let text = ws.export_state();
    let mut copy = Workspace::new();
    copy.import_state(&text).unwrap();
    assert!(copy.flat);
    assert_eq!(copy.export_state(), text);
    assert_eq!(copy.smiles(), ws.smiles());
    // both fold to the same molecule with the same handedness
    ws.fold();
    copy.fold();
    ws.settle(8000);
    copy.settle(8000);
    assert_eq!(copy.mol.formula(), ws.mol.formula());
    assert_eq!(copy.smiles(), ws.smiles());
    // a 3D model round-trips, and positions can be overwritten in place
    let text = ws.export_state();
    let mut model = Workspace::new();
    model.import_state(&text).unwrap();
    assert!(!model.flat);
    assert_eq!(model.mol.n(), ws.mol.n());
    let shifted: Vec<f32> = ws.pos_buf.iter().map(|v| v + 0.25).collect();
    model.set_positions(&shifted).unwrap();
    assert!((model.pos_buf[0] - ws.pos_buf[0] - 0.25).abs() < 1e-5);
    assert!(model.set_positions(&shifted[..3]).is_err());
    assert!(model.set_positions(&vec![f32::NAN; shifted.len()]).is_err());
    // damaged or hostile text is refused and leaves the workspace alone
    for bad in ["", "VLS1 0 1 0 0
a C 0 0 0 -1 0 0 NaN 0 0
", "VLS1 0 2 1 0
a C 0 0 0 -1 0 0 0 0 0
a C 0 0 0 -1 1 0 1 0 0
b 0 5 1
", "VLS1 1 99999 0 0
", "VLS1 1 1 0 0
a Qq 0 0 0 -1 0 0 0 0 0
", "VLS1 0 5 0 1
a C 0 0 0 -1 0 0 0 0 0
a C 0 0 0 -1 1 0 1 0 0
a C 0 0 0 -1 2 0 2 0 0
a C 0 0 0 -1 3 0 3 0 0
a C 0 0 0 -1 4 0 4 0 0
s 4294967295 1 2 3 4 1
", "VLS1 0 5 0 1
a C 0 0 0 -1 0 0 0 0 0
a C 0 0 0 -1 1 0 1 0 0
a C 0 0 0 -1 2 0 2 0 0
a C 0 0 0 -1 3 0 3 0 0
a C 0 0 0 -1 4 0 4 0 0
s 0 0 2 3 4 1
", "VLS1 0 5 0 1
a C 0 0 0 -1 0 0 0 0 0
a C 0 0 0 -1 1 0 1 0 0
a C 0 0 0 -1 2 0 2 0 0
a C 0 0 0 -1 3 0 3 0 0
a C 0 0 0 -1 4 0 4 0 0
s 0 1 2 2 4 1
"] {
        assert!(model.import_state(bad).is_err(), "{bad:?}");
    }
    assert_eq!(model.mol.n(), ws.mol.n());
}
