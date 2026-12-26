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
        ├── components/       dock, inspector, atlas, lattice, orbitals, present, stage
        ├── remote/           presenting: encrypted link, MQTT client, stage and phone sessions
        └── store/            workspace state, IndexedDB autosave, lesson deck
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
| Kernel | `bash scripts/test-core.sh` | SMILES and MOL round trips, analytic gradients against finite differences, VSEPR shapes, CIP labels for all chiral amino acids, point groups, SN2 inversion, twists and ring flips, lattices, Hueckel levels, exact state mirroring, and that every Atlas molecule folds to a converged geometry |
| End to end | `cd apps/web && npm run test:e2e` | Runs in Microsoft Edge (`VALENCE_GPU=1` uses the real GPU): the first-visit fold, the fold to a chair, the two acceptance geometries below, graph integrity through fold and flatten, and that panels never overlap at desktop, laptop and phone widths |
| Presenting | `cd apps/web && npx playwright test e2e/present.spec.ts` | A stage window mirrors the workbench to 0.01 Å (selection, hold, blank, caption); the stage follows the presenter's camera, orbitals, lattices and a lesson deck; a phone pairs over the public relay and the same QR code is refused a second time (needs internet) |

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

## Presenting

Teach from your phone while the class watches the big screen.

1. On the computer connected to the screen or projector, open `/stage` on the live site
   (https://valence-rho-eight.vercel.app/stage). It shows a QR code.
2. Scan with your phone’s camera, open the link and tap **Connect**. The first device to
   connect controls the display, so pair before projecting the code to the class.
3. Everything you do on the phone (drawing, folding, twisting, curly arrows, orbitals,
   lattices, selecting an atom) happens on the stage too, re-framed for its wide screen.

Choose **Stop** on the phone to clear the lesson and issue a fresh code. If the controller
disconnects, Stage keeps the last view. Choose **End session** on Stage to start over.

To teach without a phone, choose **Present from this computer** on Stage and **Connect**
in the new workbench tab. You can also open **Present → Open a stage window** from an
existing workbench and drag the new window to the projector.

What the presenter controls (Present panel, and the bar at the top while live):

- **Hold** keeps the current molecule on Stage while you prepare another one, even if the
  projector reloads. Release Hold to show your changes. **Blank** fades the screen to black.
- **Stage camera**: follow your view, auto-frame, or turntable.
- **On the screen**: name and formula, live readout (energy, point group, dipole, orbital),
  selection details, a spotlight on the selected atom, element labels, R/S and E/Z labels,
  narrated mechanisms (curly arrows are replayed with the leaving group's arrow), scale bar,
  text size, and a choice of White, Grid, Graphite or Black backgrounds.
- **Caption**: one line for the room.
- **Lesson**: a deck of molecules, each kept with its exact geometry, view and caption,
  stepped through with Next and Previous. It lives on the phone.
- **Compare shapes**: freeze the current shape as a ghost and show how far, and how much
  energy, the molecule has moved from it.

On the stage's keyboard: **F** full screen, **P** show a new pairing code (another phone can
take over), **B** blank, **0** re-frame.

### How the link works

There is no server of our own and no database. The phone and the stage talk through two
public MQTT brokers at once (EMQX and HiveMQ), so either can fail without dropping the link,
and switch to a direct WebRTC data channel when the network allows it (same Wi-Fi without
client isolation). Two windows of one browser use a BroadcastChannel instead.

- Every message is sealed with AES-GCM. The key is derived from a secret in the QR code's URL
  fragment, which browsers never send to a server; the brokers only see ciphertext.
- The QR code works once. The first phone to use it receives a fresh session secret and the
  pairing secret is dropped, so a photo of the screen taken later is worthless. Press **P** to
  pair a different phone; the previous one is told to stop.
- Opening a pairing link only asks; nothing is shown on the stage until the presenter taps
  **Connect**, so a link sent from elsewhere cannot put someone's workbench on a stranger's screen.
- Every link gets a new random id, and messages for one end are addressed to its id. A message
  recorded off a broker and played back later is addressed to a link that no longer exists, so
  it cannot end the session, steer the camera or unseat the controller.
- The phone's engine is wrapped so each editing call is repeated on the stage's engine. Both
  kernels are deterministic; when the phone's model comes to rest, the stage snaps to its exact
  positions, so the room sees the same geometry to a hundredth of an ångström.
- Messages are numbered. A lost message makes the stage ask for a full snapshot
  (`Engine.export_state`, which keeps what a MOL file loses: implicit hydrogens, stereo seeds,
  both coordinate sets).
- The public brokers are free services with no uptime promise. If one is down the other
  carries the link; if both are, presenting pauses until one returns.
