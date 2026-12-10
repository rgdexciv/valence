# Valence

Sketch a molecule flat, fold it into 3D.

Valence is an interactive 2D-to-3D chemistry workbench. You draw a skeletal structure on a
drafting grid (or paste SMILES), press **Fold**, and a force field running in WebAssembly
relaxes it into its real shape while the camera tilts into 3D. From there you build atom by
atom, watch bulky groups push their neighbours away, twist bonds, flip rings, draw curly
arrows, and switch between organic molecules, coordination complexes and crystal lattices.

## How it is built

```
valence/
├── crates/valence-core/      Rust kernel, compiled to WebAssembly
│   └── src/
│       ├── lib.rs            WASM API and zero-copy buffer pointers
│       ├── workspace.rs      the live molecule: editing, folding, twisting, mechanisms
│       ├── topology/         petgraph molecular graph, SMILES and MOL I/O, custom elements
│       ├── mechanics/        VSEPR folding kernel, 2D layout, force field, live solver
│       ├── chemistry/        CIP stereo, aromaticity, point groups, crystal field,
│       │                     lattices, orbitals (hydrogen-like and Hueckel)
│       └── atlas/            element table, molecule and reaction catalogue, constants
└── apps/web/                 Next.js + Three.js presentation layer
    └── src/
        ├── wasm/             generated package and the typed bridge (zero-copy views)
        ├── shaders/          GLSL: studio lighting, atoms, bonds, glass, raymarched fields, grid
        ├── canvas/           the Three.js scene (instancing, picking, tools, fold animation) and
        │                     its render pipeline (shadows, ambient occlusion, tone mapping)
        ├── components/       dock, inspector, atlas, lattice, orbitals, lab
        └── store/            workspace state, IndexedDB autosave, lab links
```

The kernel owns the molecule. Each frame the solver takes a few gradient steps and writes
atom positions, bond sticks and ambient occlusion into contiguous buffers. JavaScript wraps
those buffers as typed-array views on WASM memory and hands them to Three.js as instanced
attributes, so positions go from the solver to the GPU without being copied or serialised.
Scalar fields (electron density, orbitals) are sampled on a grid in Rust, converted to half
floats and raymarched in a fragment shader.

## Run it

Requirements: Node 22+, and for kernel work a Rust toolchain with the
`wasm32-unknown-unknown` target and `wasm-pack`.

```bash
cd apps/web
npm install
npm run dev            # http://localhost:3277
```

The compiled kernel is committed (`apps/web/src/wasm/pkg`, `apps/web/public/wasm`), so the
web app runs without Rust. After changing Rust code:

```bash
bash scripts/build-wasm.sh     # rebuild the WebAssembly package
bash scripts/test-core.sh      # kernel tests
```

On Windows with Rust inside WSL, the root `package.json` wraps these:
`npm run build:wasm`, `npm run test:core`.

## Tests

| Suite | Command | What it checks |
| --- | --- | --- |
| Kernel | `bash scripts/test-core.sh` | SMILES and MOL round trips, analytic gradients against finite differences, VSEPR shapes, CIP labels for all chiral amino acids, point groups, SN2 inversion, twists and ring flips, lattices, Hueckel levels, and that every Atlas molecule folds to a converged geometry |
| End to end | `cd apps/web && npm run test:e2e` | Runs in Microsoft Edge (`VALENCE_GPU=1` uses the real GPU): the first-visit fold, the fold to a chair, the two acceptance geometries below, graph integrity through fold and flatten, and that panels never overlap at desktop, laptop and phone widths |

Acceptance geometries, both driven through the real interface:

1. **Steric bulk.** Build ethane, swap one hydrogen for *tert*-butyl: the adjacent C-C-C
   angle opens beyond 109.5°.
2. **Inorganic geometry.** Place platinum, attach four chlorines: the ligands settle at 90°
   in a square plane (point group D4h), not a tetrahedron.

## What the chemistry is and is not

- The force field is UFF-style: harmonic stretches, cosine-harmonic bends against each
  centre's VSEPR polyhedron, cosine torsions, out-of-plane terms and a soft-core
  Lennard-Jones. Geometries and relative strain are meaningful; absolute energies are
  estimates and should only be compared between shapes of the same molecule.
- Partial charges are Gasteiger-Marsili; the dipole moment derived from them is approximate.
- Molecular orbitals are Hueckel pi orbitals only. Atomic orbitals are hydrogen-like with
  Slater effective charges.
- Curly arrows move bonds and formal charges and let the solver animate the result. It is a
  mechanism illustration, not a transition-state calculation.
- Hapticity (ferrocene, Zeise's salt) and E/Z notation in written SMILES are not supported.
- Element data covers hydrogen to radon, plus any elements you define.

## Lab sessions

A lab link carries the whole molecule, the task text and the frozen reference inside the URL
fragment, so it needs no server. Live rooms use Supabase Realtime broadcast and switch on when
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set in `apps/web/.env.local`.

Live rooms have no accounts. The 16-character room code is the only key: anyone who holds it can
send a molecule or a result to the room. Messages are validated, and a received molecule is only
loaded after the student accepts it. To enforce roles on the server, add Supabase Auth, switch the
channel to `private: true` and write RLS policies on `realtime.messages`.
