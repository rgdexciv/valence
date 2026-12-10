//! Every Atlas molecule must fold from SMILES into a clean, converged 3D structure.

use valence_core::atlas::catalog::ENTRIES;
use valence_core::chemistry::organic;
use valence_core::workspace::Workspace;

#[test]
fn every_atlas_molecule_folds_cleanly() {
    let mut report = String::new();
    let mut bad = vec![];
    for e in ENTRIES {
        let mut ws = Workspace::new();
        ws.load_smiles(e.smiles, true).unwrap();
        ws.settle(60000);
        // worst bond stretch relative to its reference length
        let mut worst: f64 = 0.0;
        for b in &ws.ff.bonds {
            let d = ws.measure_distance(b.i as usize, b.j as usize);
            worst = worst.max((d - b.r0).abs());
        }
        let n = ws.mol.n() as f64;
        let per_atom = ws.solver.energy / n;
        let stereo = organic::stereocenters(&ws.mol, &ws.centers).len();
        report.push_str(&format!(
            "{:<18} atoms {:>3}  steps {:>6}  settled {}  E/atom {:>7.3}  worst bond {:.3}  stereo {}\n",
            e.id, ws.mol.n(), ws.solver.steps, ws.solver.settled, per_atom, worst, stereo
        ));
        let strained = matches!(e.id, "cyclopropane" | "cyclobutane" | "penicillin-g" | "norbornane");
        if !ws.solver.settled || worst > 0.12 || per_atom > if strained { 4.0 } else { 1.6 } {
            bad.push(e.id);
        }
    }
    eprintln!("{report}");
    assert!(bad.is_empty(), "poorly folded: {bad:?}\n{report}");
}
