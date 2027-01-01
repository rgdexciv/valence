# Valence

**Sketch a molecule flat, fold it into 3D.**

Valence is an interactive 2D-to-3D chemistry workbench that runs in the browser with a Rust + WebAssembly physics kernel and Three.js WebGL2 rendering. Draw a skeletal structure on a calibrated drafting grid (or paste SMILES), press **Fold into 3D**, and watch a live force field relax it into its real shape — then inspect symmetry, twist bonds, render raymarched orbitals, build crystal lattices, or present live from your phone to a projector.

Built for chemistry students, educators, and researchers who want tactile molecular geometry, instant orbitals, and classroom-ready visuals without installing desktop suites.

**Live app:** [valence-rho-eight.vercel.app](https://valence-rho-eight.vercel.app)

![Valence Research workspace showing Caffeine (C8H10N4O2) folded in 3D on calibrated drafting paper with the tools/elements/fragments dock on the left, strain energy convergence chart, point group Cs, and dipole moment 1.55 D in the Inspector on the right.](docs/images/hero-research-caffeine.png)

*Caffeine (`C₈H₁₀N₄O₂`, `194.19 g/mol`) in the Research workspace: live UFF-style force field at rest (`11.76 kcal/mol`), point group `Cₛ`, dipole moment `1.55 D`, calibrated ångström rulers, and SMILES bar.*

---

## Visual Preview

![Animated walkthrough showing a flat 2D cyclohexane hexagon folding live into a 3D chair conformation with D3d symmetry and relaxing under the force field.](docs/images/fold-walkthrough.gif)

*Sketch a flat cyclohexane hexagon on the drafting grid, click **Fold into 3D**, and watch the solver relax it into the `D₃d` chair conformation in real time.*

| Raymarched Molecular Orbitals (Hückel π) | Analysis Mode & 3D Angle Measurement |
| --- | --- |
| ![Benzene LUMO molecular orbital raymarched in 3D with alternating blue and red phase lobes, nodal planes, and the Hückel orbital energy ladder panel.](docs/images/orbitals-benzene-lumo.png) | ![Aspirin in Analysis mode showing a 2D skeletal diagram with numbered atom picks, a 3D projected Angle 119.99° arc badge (C1-C2-O3), and an exportable atomic coordinates and partial charge table.](docs/images/analysis-workspace.png) |
| *Benzene `LUMO` (`E = α − 1.000β`, `D₆h`): real-time raymarched +/− phase lobes with an interactive Hückel π energy diagram and atomic orbital selector (`s`, `p`, `d`, `f`).* | *Aspirin (`C₉H₈O₄`) in Analysis mode: synchronized 2D skeletal diagram, 3D angle arc (`119.99°`), and exportable XYZ/partial-charge CSV table.* |

| Crystal Lattice Builder | Lecture Mode & Coordination Chemistry |
| --- | --- |
| ![Rock salt (NaCl) 3x3x3 crystal lattice built in Valence showing alternating sodium and chloride ions, wireframe unit cells, lattice constant slider, and crystal properties.](docs/images/crystal-lattice-nacl.png) | ![Cisplatin coordination complex (Cl2H6N2Pt) in Lecture mode on a clean white studio stage with a large serif formula, element legend, and editable lecture note.](docs/images/lecture-cisplatin.png) |
| *Table salt (`NaCl`, rock salt) extruded to `3 × 3 × 3` unit cells with live lattice constant, atom count, coordination number, packing fraction, and density readouts.* | *Cisplatin (`Cl₂H₆N₂Pt`, square planar) in Lecture mode: clean white studio view, editable slide notes, and instant pairing with a projector Stage.* |

---

## Key Features

### Interactive 2D-to-3D Molecular Workbench
- **Draw or paste SMILES:** Build atom by atom on a drafting grid using common elements, the full periodic table, custom-defined elements, rings, and functional/ligand fragment groups — or paste SMILES and import `.mol`/`.sdf` files.
- **Live folding & relaxation:** A Rust/WASM force field relaxes flat sketches into 3D shapes with analytic gradients, VSEPR polyhedra, and real-time dragging. Watch bulky groups push neighbours apart, twist bonds, flip rings, and replay **curly-arrow** mechanisms.
- **Multi-view rendering:** Switch seamlessly between **Sticks**, **Filled** (glass van der Waals spheres), **Cloud** (electron density), **Surface** (van der Waals surface), and **Orbitals** (hydrogen-like atomic and Hückel π molecular orbitals), all rendered with custom GLSL shaders and raymarching.

### Three Purpose-Built Workspaces
- **Research:** Full builder, fragment rail, live strain-energy curve with bond/angle/torsion/clash breakdown, point group symmetry, dipole moment arrow, and R/S stereochemistry inspection.
- **Analysis:** Synchronized 2D skeletal diagram and 3D model with live **Distance**, **Angle**, and **Dihedral** measurements projected as 3D arcs, plus a sortable coordinates and Gasteiger-Marsili partial-charge table with **CSV export**.
- **Lecture:** Distraction-free white studio canvas with large formula typography, element legend, editable lecture notes, custom workspace presets, and high-resolution **PNG export**.

### Atlas, Lattices & Classroom Presenting
- **Chemical Atlas:** Curated catalogue of organic molecules, conformations, aromatics, all 20 amino acids, drugs/natural products, main-group VSEPR geometries, inorganic complexes, and named reactions.
- **Crystal Lattices:** Built-in presets (*Copper*, *Iron*, *Gold*, *Diamond*, *Silicon*, *Table salt*, *Caesium chloride*, *Zinc sulfide*, and more) across 7 unit cells (`sc`, `bcc`, `fcc`, `diamond`, `nacl`, `cscl`, `zns`) extruded from `1×1×1` up to `8×8×8` with coordination number, nearest neighbour, packing fraction, and density.
- **Phone-to-Projector Stage (`/stage`):** Pair your phone via a single-use QR code with end-to-end AES-GCM encryption over public MQTT brokers and WebRTC — zero backend server required. Control **Hold**, **Blank**, captions, lesson decks, shape comparison ghosts, and backgrounds (*White*, *Grid*, *Graphite*, *Black*).
- **Exports & persistence:** Copy SMILES, export `.mol`, download coordinates `.csv`, save model PNGs, and persist workspace presets and notes locally in IndexedDB/localStorage.

---

## How It Works

1. **Sketch or load a structure**
   Pick an element, ring, or fragment from the **Research** dock, open a curated entry from **Atlas**, import a `.mol`/`.sdf` file, or paste a SMILES string into the bottom bar.
2. **Fold into 3D**
   Press **Fold into 3D** (or `F`). The Rust kernel initializes coordinates from VSEPR geometry and runs gradient steps every frame while the camera smoothly tilts into 3D.
3. **Manipulate & inspect**
   Drag atoms while neighbours relax around them, twist bonds, flip rings, apply curly arrows, toggle dipole vectors, or inspect **Strain energy**, **Point group**, and **Dipole moment**.
4. **Explore orbitals, lattices & measurements**
   Switch to **Orbitals** to raymarch Hückel π MOs (`HOMO`/`LUMO`) or atomic orbitals (`s`, `p`, `d`, `f`), open **Lattice** to extrude crystal cells, or switch to **Analysis** to measure 3D distances, angles, and dihedrals and export CSV coordinates.
5. **Present or export**
   Switch to **Lecture** for clean slides, export `.mol`/`.csv`/`.png`, or open **Present → `/stage`** to control a classroom projector directly from your phone.

---

## Technical Overview

```text
valence/
├── crates/valence-core/      Rust kernel, compiled to WebAssembly
│   └── src/
│       ├── lib.rs            WASM API and zero-copy buffer pointers
│       ├── workspace.rs      the live molecule: editing, folding, twisting, mechanisms
│       ├── topology/         petgraph molecular graph, SMILES and MOL I/O, custom elements
│       ├── mechanics/        VSEPR folding kernel, 2D layout, force field, live solver
│       ├── chemistry/        CIP stereo, aromaticity, point groups, crystal field,
│       │                     lattices, orbitals (hydrogen-like and Hückel)
│       └── atlas/            element table, molecule and reaction catalogue, constants
└── apps/web/                 Next.js 16 + React 19 + Three.js presentation layer
    └── src/
        ├── wasm/             generated package and typed bridge (zero-copy views)
        ├── shaders/          GLSL: studio lighting, atoms, bonds, glass, raymarched fields, grid
        ├── canvas/           Three.js scene (instancing, picking, tools, fold animation) and
        │                     render pipeline (shadows, ambient occlusion, tone mapping)
        ├── components/       dock, inspector, analysis, lecture, atlas, lattice, orbitals, present, stage
        ├── remote/           presenting: encrypted link, MQTT client, stage and phone sessions
        └── store/            workspace state, IndexedDB autosave, layout, presets, lesson deck
```

The kernel owns the molecule. Each frame the solver takes a few gradient steps and writes atom positions, bond sticks, and ambient occlusion into contiguous buffers. JavaScript wraps those buffers as typed-array views on WASM memory and hands them to Three.js as instanced attributes, so positions go from the solver to the GPU without being copied or serialised. Scalar fields (electron density, orbitals) are sampled on a grid in Rust, converted to half floats, and raymarched in a fragment shader.

### Run Locally

**Requirements:** Node 22+, and for kernel work a Rust toolchain with the `wasm32-unknown-unknown` target and `wasm-pack`.

The compiled kernel is committed (`apps/web/src/wasm/pkg`, `apps/web/public/wasm`), so the web app runs without Rust:

```bash
cd apps/web
npm install
npm run dev            # http://localhost:3277
```

After changing Rust code:

```bash
bash scripts/build-wasm.sh     # rebuild the WebAssembly package
bash scripts/test-core.sh      # kernel tests
```

On Windows with Rust inside WSL, the root `package.json` wraps these:

```bash
npm run build:wasm
npm run test:core
```

### Tests

| Suite | Command | What it checks |
| --- | --- | --- |
| Kernel | `bash scripts/test-core.sh` | SMILES and MOL round trips, analytic gradients against finite differences, VSEPR shapes, CIP labels for all chiral amino acids, point groups, Sₙ2 inversion, twists and ring flips, lattices, Hückel levels, exact state mirroring, and that every Atlas molecule folds to a converged geometry |
| End to end | `cd apps/web && npm run test:e2e` | Runs in Microsoft Edge (`VALENCE_GPU=1` uses the real GPU): the first-visit fold, the fold to a chair, the two acceptance geometries below, graph integrity through fold and flatten, and that panels never overlap at desktop, laptop, and phone widths |
| Presenting | `cd apps/web && npx playwright test e2e/present.spec.ts` | A stage window mirrors the workbench to 0.01 Å (selection, hold, blank, caption); the stage follows the presenter's camera, orbitals, lattices, and a lesson deck; a phone pairs over the public relay and the same QR code is refused a second time (needs internet) |

Acceptance geometries, both driven through the real interface:

1. **Steric bulk:** Build ethane, swap one hydrogen for *tert*-butyl — the adjacent C–C–C angle opens beyond 109.5°.
2. **Inorganic geometry:** Place platinum, attach four chlorines — the ligands settle at 90° in a square plane (point group `D₄h`), not a tetrahedron.

---

## What the Chemistry Is and Is Not

- The force field is UFF-style: harmonic stretches, cosine-harmonic bends against each centre's VSEPR polyhedron, cosine torsions, out-of-plane terms, and a soft-core Lennard-Jones. Geometries and relative strain are meaningful; absolute energies are estimates and should only be compared between shapes of the same molecule.
- Partial charges are Gasteiger-Marsili; the dipole moment derived from them is approximate.
- Molecular orbitals are Hückel π orbitals only. Atomic orbitals are hydrogen-like with Slater effective charges.
- Curly arrows move bonds and formal charges and let the solver animate the result. It is a mechanism illustration, not a transition-state calculation.
- Hapticity (ferrocene, Zeise's salt) and E/Z notation in written SMILES are not supported.
- Element data covers hydrogen to radon, plus any elements you define.

---

## Presenting (Classroom Stage)

Teach from your phone while the class watches the big screen.

1. On the computer connected to the screen or projector, open [`/stage`](https://valence-rho-eight.vercel.app/stage). It shows a QR code.
2. Scan with your phone's camera, open the link, and tap **Connect**. The first device to connect controls the display, so pair before projecting the code to the class.
3. Everything you do on the phone (drawing, folding, twisting, curly arrows, orbitals, lattices, selecting an atom) happens on the stage too, re-framed for its wide screen.

Choose **Stop** on the phone to clear the lesson and issue a fresh code. If the controller disconnects, Stage keeps the last view. Choose **End session** on Stage to start over.

To teach without a phone, choose **Present from this computer** on Stage and **Connect** in the new workbench tab. You can also open **Present → Open a stage window** from an existing workbench and drag the new window to the projector.

### Presenter Controls

- **Hold** keeps the current molecule on Stage while you prepare another one, even if the projector reloads. Release Hold to show your changes. **Blank** fades the screen to black.
- **Stage camera:** follow your view, auto-frame, or turntable.
- **On the screen:** name and formula, live readout (energy, point group, dipole, orbital), selection details, a spotlight on the selected atom, element labels, R/S and E/Z labels, narrated mechanisms (curly arrows are replayed with the leaving group's arrow), scale bar, text size, and a choice of *White*, *Grid*, *Graphite*, or *Black* backgrounds.
- **Caption:** one line for the room.
- **Lesson:** a deck of molecules, each kept with its exact geometry, view, and caption, stepped through with Next and Previous. It lives on the phone.
- **Compare shapes:** freeze the current shape as a ghost and show how far, and how much energy, the molecule has moved from it.

On the stage's keyboard: **F** full screen, **P** show a new pairing code (another phone can take over), **B** blank, **0** re-frame.

### How the Link Works

There is no server of our own and no database. The phone and the stage talk through two public MQTT brokers at once (EMQX and HiveMQ), so either can fail without dropping the link, and switch to a direct WebRTC data channel when the network allows it (same Wi-Fi without client isolation). Two windows of one browser use a `BroadcastChannel` instead.

- Every message is sealed with **AES-GCM**. The key is derived from a secret in the QR code's URL fragment, which browsers never send to a server; the brokers only see ciphertext.
- The QR code works once. The first phone to use it receives a fresh session secret and the pairing secret is dropped, so a photo of the screen taken later is worthless. Press **P** to pair a different phone; the previous one is told to stop.
- Opening a pairing link only asks; nothing is shown on the stage until the presenter taps **Connect**, so a link sent from elsewhere cannot put someone's workbench on a stranger's screen.
- Every link gets a new random id, and messages for one end are addressed to its id. A message recorded off a broker and played back later is addressed to a link that no longer exists, so it cannot end the session, steer the camera, or unseat the controller.
- The phone's engine is wrapped so each editing call is repeated on the stage's engine. Both kernels are deterministic; when the phone's model comes to rest, the stage snaps to its exact positions, so the room sees the same geometry to a hundredth of an ångström.
- Messages are numbered. A lost message makes the stage ask for a full snapshot (`Engine.export_state`, which keeps what a MOL file loses: implicit hydrogens, stereo seeds, and both coordinate sets).
- The public brokers are free services with no uptime promise. If one is down the other carries the link; if both are, presenting pauses until one returns.
