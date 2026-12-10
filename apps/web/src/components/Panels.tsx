"use client";

import { useState } from "react";
import { type Role, joinRoom, leaveRoom, liveAvailable, newRoomCode, validRoomCode } from "@/store/lab";
import {
  answerIncoming,
  clearReference,
  defineElement,
  freezeReference,
  notify,
  openLab,
  receiveState,
  receiveSubmission,
  setLabField,
  setLattice,
  setPanel,
  shareLab,
  showOrbital,
  submitLab,
  useWorkspace,
} from "@/store/workspace";
import { message } from "@/wasm/engine";
import { cpk } from "@/lib/swatch";
import { Row, Section, Sheet, SheetHeader } from "./ui";

// ---------------------------------------------------------------- crystal lattices

const CELLS: { id: string; label: string; binary: boolean }[] = [
  { id: "sc", label: "Simple cubic", binary: false },
  { id: "bcc", label: "Body-centred", binary: false },
  { id: "fcc", label: "Face-centred", binary: false },
  { id: "diamond", label: "Diamond", binary: false },
  { id: "nacl", label: "Rock salt", binary: true },
  { id: "cscl", label: "Caesium chloride", binary: true },
  { id: "zns", label: "Zinc blende", binary: true },
];

const PRESETS: { name: string; kind: string; elA: number; elB: number; a: number }[] = [
  { name: "Copper", kind: "fcc", elA: 29, elB: 17, a: 3.61 },
  { name: "Iron", kind: "bcc", elA: 26, elB: 17, a: 2.87 },
  { name: "Polonium", kind: "sc", elA: 84, elB: 17, a: 3.35 },
  { name: "Gold", kind: "fcc", elA: 79, elB: 17, a: 4.08 },
  { name: "Tungsten", kind: "bcc", elA: 74, elB: 17, a: 3.16 },
  { name: "Diamond", kind: "diamond", elA: 6, elB: 17, a: 3.57 },
  { name: "Silicon", kind: "diamond", elA: 14, elB: 17, a: 5.43 },
  { name: "Table salt", kind: "nacl", elA: 11, elB: 17, a: 5.64 },
  { name: "Caesium chloride", kind: "cscl", elA: 55, elB: 17, a: 4.12 },
  { name: "Zinc sulfide", kind: "zns", elA: 30, elB: 16, a: 5.41 },
];

export function LatticePanel() {
  const on = useWorkspace((s) => s.latticeOn);
  const l = useWorkspace((s) => s.lattice);
  const elements = useWorkspace((s) => s.elements);
  const binary = CELLS.find((c) => c.id === l.kind)?.binary ?? false;
  const real = elements.filter((e) => e.z > 0);
  if (!on) return null;

  return (
    <Sheet open={on} from="left" label="Crystal lattice" className="dock z-20 flex flex-col max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[50%] max-md:border-t md:w-[320px] md:shrink-0 md:border-r">
      <SheetHeader title="Crystal lattice" onClose={() => setLattice(null)} />
      <div className="scroll min-h-0 flex-1">
        <Section title="Start from a material">
          <div className="flex flex-wrap gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.name}
                className="ctl ctl-quiet !min-h-8 !px-2.5 text-[12.5px]"
                data-on={l.kind === p.kind && l.elA === p.elA && Math.abs(l.a - p.a) < 1e-6}
                onClick={() => setLattice({ kind: p.kind, elA: p.elA, elB: p.elB, a: p.a })}
              >
                {p.name}
              </button>
            ))}
          </div>
        </Section>
        <Section title="Unit cell">
          <div className="flex flex-wrap gap-1">
            {CELLS.map((c) => (
              <button key={c.id} className="ctl ctl-quiet !min-h-8 !px-2.5 text-[12.5px]" data-on={l.kind === c.id} aria-pressed={l.kind === c.id} onClick={() => setLattice({ kind: c.id })} data-testid={`cell-${c.id}`}>
                {c.label}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-[12px] text-ink-2">
              {binary ? "Cation" : "Element"}
              <select className="field mt-1" value={l.elA} onChange={(e) => setLattice({ elA: Number(e.target.value) })}>
                {real.map((e) => (
                  <option key={e.z} value={e.z}>
                    {e.sym} {e.name}
                  </option>
                ))}
              </select>
            </label>
            {binary && (
              <label className="text-[12px] text-ink-2">
                Anion
                <select className="field mt-1" value={l.elB} onChange={(e) => setLattice({ elB: Number(e.target.value) })}>
                  {real.map((e) => (
                    <option key={e.z} value={e.z}>
                      {e.sym} {e.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="mt-3 block text-[12px] text-ink-2">
            <span className="flex justify-between">
              Lattice constant a <span className="num text-ink">{l.a.toFixed(2)} Å</span>
            </span>
            <input className="mt-1 w-full" type="range" min={2} max={8} step={0.01} value={l.a} onChange={(e) => setLattice({ a: Number(e.target.value) })} />
          </label>
        </Section>
        <Section title="Extrude lattice">
          <label className="block text-[12px] text-ink-2">
            <span className="flex justify-between">
              Unit cells along each edge <span className="num text-ink">{l.n} × {l.n} × {l.n}</span>
            </span>
            <input className="mt-1 w-full" type="range" min={1} max={8} step={1} value={l.n} onChange={(e) => setLattice({ n: Number(e.target.value) })} data-testid="extrude" />
          </label>
          <p className="mt-2 text-[12px] leading-snug text-ink-3">Each cell is the basis translated along the lattice vectors a₁, a₂, a₃. The bright box is one unit cell.</p>
        </Section>
        {l.info && (
          <Section title="This crystal">
            <Row label="Atoms shown">
              <span className="num" data-testid="lattice-atoms">
                {l.info.atoms}
              </span>
            </Row>
            <Row label="Atoms per unit cell">
              <span className="num">{l.info.perCell}</span>
            </Row>
            <Row label="Coordination number">
              <span className="num">{l.info.coordination}</span>
            </Row>
            <Row label="Nearest neighbour">
              <span className="num">{l.info.nearest.toFixed(3)} Å</span>
            </Row>
            {l.info.packing > 0 && (
              <Row label="Packing fraction">
                <span className="num">{(l.info.packing * 100).toFixed(1)}%</span>
              </Row>
            )}
            <Row label="Density">
              <span className="num">{l.info.density.toFixed(2)} g/cm³</span>
            </Row>
          </Section>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- orbitals

const L_NAMES = ["s", "p", "d", "f"];
const M_NAMES: string[][] = [["s"], ["py", "pz", "px"], ["dxy", "dyz", "dz²", "dxz", "dx²−y²"], ["fy(3x²−y²)", "fxyz", "fyz²", "fz³", "fxz²", "fz(x²−y²)", "fx(x²−3y²)"]];

export function OrbitalPanel() {
  const open = useWorkspace((s) => s.panel === "orbital" && s.view === "orbital" && !s.flat);
  const o = useWorkspace((s) => s.orbital);
  const selected = useWorkspace((s) => s.atomInfo);

  return (
    <Sheet open={open} from="bottom" label="Orbitals" className="float absolute inset-x-2 bottom-[72px] z-10 md:inset-x-auto md:bottom-auto md:left-4 md:top-4 md:w-[284px]">
      <div className="flex items-center gap-1 border-b border-line p-1.5">
        <button className="ctl !min-h-8 flex-1" data-on={o.kind === "mo"} aria-pressed={o.kind === "mo"} onClick={() => showOrbital({ kind: "mo" })} data-testid="orb-mo">
          Molecular (π)
        </button>
        <button className="ctl !min-h-8 flex-1" data-on={o.kind === "atomic"} aria-pressed={o.kind === "atomic"} onClick={() => showOrbital({ kind: "atomic" })} data-testid="orb-atomic">
          Atomic
        </button>
      </div>
      <div className="p-3">
        <p className="text-[15px] font-semibold" data-testid="orb-label">
          {o.label || "Orbital"}
        </p>
        <p className="text-[12.5px] text-ink-2">{o.detail}</p>
        <p className="mt-2 flex gap-4 text-[12px] text-ink-2">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#4f93ff]" /> + phase
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#f0525a]" /> − phase
          </span>
        </p>
        {o.kind === "mo" ? (
          <div className="mt-3">
            {/* an orbital energy diagram: highest at the top, with the gap drawn where it is */}
            <ol className="scroll max-h-[min(340px,38vh)] max-md:max-h-[132px]">
              {o.energies.map((_, i) => {
                const k = o.energies.length - 1 - i;
                const x = o.energies[k];
                const rel = k - o.homo;
                const name = rel === 0 ? "HOMO" : rel === 1 ? "LUMO" : rel < 0 ? `HOMO−${-rel}` : `LUMO+${rel - 1}`;
                return (
                  <li key={k} className={rel === 1 ? "mb-1 border-b border-line-strong pb-1" : ""}>
                    <button className="ctl !min-h-7 w-full !justify-between !px-2.5 text-[12.5px]" data-on={k === o.index} aria-pressed={k === o.index} onClick={() => showOrbital({ kind: "mo", offset: rel })}>
                      {name}
                      <span className="num font-medium">
                        {rel <= 0 ? "filled" : "empty"}
                        <span className="ml-2 inline-block w-[58px] text-right">
                          {x >= 0 ? "+" : "−"}
                          {Math.abs(x).toFixed(2)}β
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="mt-2 text-[12px] text-ink-3">Hückel theory: each π orbital is a sum of carbon and heteroatom p orbitals.</p>
          </div>
        ) : (
          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-1">
              <span className="w-12 text-[12px] text-ink-2">Shell</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} className="ctl ctl-quiet !min-h-8 !px-3" data-on={o.n === n} aria-pressed={o.n === n} onClick={() => showOrbital({ kind: "atomic", n, l: Math.min(o.l, n - 1), m: 0 })}>
                  {n}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="w-12 text-[12px] text-ink-2">Type</span>
              {L_NAMES.map((name, l) => (
                <button key={name} className="ctl ctl-quiet !min-h-8 !px-3" data-on={o.l === l} aria-pressed={o.l === l} disabled={l > o.n - 1} onClick={() => showOrbital({ kind: "atomic", l, m: 0 })}>
                  {name}
                </button>
              ))}
            </div>
            {o.l > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="w-12 text-[12px] text-ink-2">Shape</span>
                {M_NAMES[o.l].map((name, k) => {
                  const m = k - o.l;
                  return (
                    <button key={name} className="ctl ctl-quiet !min-h-8 !px-2.5 text-[12.5px]" data-on={o.m === m} aria-pressed={o.m === m} onClick={() => showOrbital({ kind: "atomic", m })}>
                      {name}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11.5px] text-ink-3">{selected ? `Centred on the selected ${selected.name.toLowerCase()} atom.` : "Select an atom to centre the orbital on it."} Hydrogen-like orbital with a Slater effective nuclear charge.</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- lab

export function LabPanel() {
  const open = useWorkspace((s) => s.panel === "lab");
  const lab = useWorkspace((s) => s.lab);
  const flat = useWorkspace((s) => s.flat);
  const [room, setRoom] = useState("");
  const [joined, setJoined] = useState<Role | null>(null);
  const [busy, setBusy] = useState(false);

  const copyLink = async (make: () => Promise<string | null>, done: string) => {
    const link = await make();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      notify(done);
    } catch {
      window.prompt("Copy this link", link);
    }
  };

  const join = async (code: string, as: Role) => {
    setBusy(true);
    try {
      await joinRoom(code, lab.from, as, {
        onState: receiveState,
        onSubmission: (p) => {
          receiveSubmission(p);
          notify(`${p.from || "A student"} submitted a result.`);
        },
        onPeers: (peers) => setLabField({ peers }),
      });
      setRoom(code);
      setJoined(as);
      notify(as === "instructor" ? "Room open. Send the code to your students only." : "Joined the room.");
    } catch (e) {
      notify(message(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} from="right" label="Lab session" className="dock absolute inset-y-0 right-0 z-30 flex w-[min(400px,100%)] flex-col border-l">
      <SheetHeader title="Lab session" onClose={() => setPanel("lab")} />
      <div className="scroll min-h-0 flex-1">
        <Section title="The task">
          <textarea
            className="field !min-h-[72px] resize-none py-2 leading-snug"
            placeholder="For example: find the lowest-energy conformation of butane."
            value={lab.task}
            maxLength={2000}
            onChange={(e) => setLabField({ task: e.target.value })}
            aria-label="Task for the students"
          />
          <input className="field mt-2" placeholder="Your name (shown on what you send)" value={lab.from} maxLength={80} onChange={(e) => setLabField({ from: e.target.value })} aria-label="Your name" />
        </Section>

        <Section title="Instructor">
          <p className="mb-2 text-[12.5px] leading-snug text-ink-2">Freeze the molecule as it stands and hand out a link. Everything travels inside the link itself.</p>
          <button className="ctl ctl-solid w-full" disabled={flat} onClick={() => void copyLink(shareLab, "Lab link copied. The frozen state is the reference.")} data-testid="lab-share">
            Freeze and copy lab link
          </button>
        </Section>

        <Section title="Compared with the reference">
          {lab.hasReference ? (
            <>
              <Row label="Shape difference (RMSD)">
                <span className="num" data-testid="lab-rmsd">
                  {lab.rmsd < 0 ? "different atoms" : `${lab.rmsd.toFixed(3)} Å`}
                </span>
              </Row>
              <Row label="Energy difference">
                <span className={`num ${lab.dE < -0.005 ? "text-signal" : lab.dE > 0.005 ? "text-alert" : ""}`}>
                  {lab.dE > 0 ? "+" : ""}
                  {lab.dE.toFixed(2)} kcal/mol
                </span>
              </Row>
              <p className="mt-1 text-[12px] text-ink-3">The white wireframe is the reference, fitted onto your current shape.</p>
              <div className="mt-2 flex gap-1">
                <button className="ctl ctl-quiet flex-1" onClick={() => void copyLink(submitLab, "Result link copied. Send it to your instructor.")} data-testid="lab-submit">
                  Copy my result link
                </button>
                <button className="ctl" onClick={clearReference}>
                  Clear
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-[12.5px] leading-snug text-ink-2">No reference yet. Freeze one to measure how far a new shape has moved and how its energy compares.</p>
              <button className="ctl ctl-quiet mt-2 w-full" disabled={flat} onClick={freezeReference} data-testid="lab-freeze">
                Freeze current shape as reference
              </button>
            </>
          )}
        </Section>

        <Section title="Live room">
          {liveAvailable ? (
            <>
              <div className="flex gap-1">
                <input className="field code" placeholder="Room code" value={room} onChange={(e) => setRoom(e.target.value)} aria-label="Room code" disabled={joined !== null} />
                {joined ? (
                  <button
                    className="ctl ctl-quiet shrink-0"
                    onClick={() => {
                      void leaveRoom();
                      setJoined(null);
                      setLabField({ incoming: null, peers: 0 });
                    }}
                  >
                    Leave
                  </button>
                ) : (
                  <button className="ctl ctl-quiet shrink-0" disabled={busy || !validRoomCode(room.trim())} onClick={() => void join(room.trim(), "student")}>
                    Join
                  </button>
                )}
              </div>
              {!joined && (
                <button className="ctl ctl-quiet mt-1 w-full" disabled={busy} onClick={() => void join(newRoomCode(), "instructor")}>
                  Open a new room as instructor
                </button>
              )}
              {joined && (
                <p className="mt-2 text-[12.5px] text-ink-2">
                  {lab.peers} connected. {joined === "instructor" ? "Freezing sends the molecule to the room; results arrive here. Anyone with the code can take part." : "Copying your result link also sends it to the instructor."}
                </p>
              )}
              {lab.incoming && (
                <div className="mt-2 rounded-ctl border border-line-strong p-2.5">
                  <p className="text-[13px]">A molecule arrived from the room{lab.incoming.from ? `, sent by ${lab.incoming.from}` : ""}. Loading it replaces what you have open.</p>
                  <div className="mt-2 flex gap-1">
                    <button className="ctl ctl-solid" onClick={() => answerIncoming(true)}>
                      Load it
                    </button>
                    <button className="ctl" onClick={() => answerIncoming(false)}>
                      Keep mine
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-[12.5px] leading-snug text-ink-2">Live rooms are off: this build has no Supabase keys. Lab links work without a server.</p>
          )}
          {lab.submissions.length > 0 && (
            <ul className="mt-2 space-y-1">
              {lab.submissions.map((p, i) => (
                <li key={i} className="row flex items-center gap-2 rounded-ctl px-2 py-1.5 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{p.from || "Unnamed"}</span>
                  <span className="num text-ink-2">{p.energy !== undefined ? `${p.energy.toFixed(2)} kcal/mol` : ""}</span>
                  <button className="ctl ctl-quiet !min-h-8 text-[12.5px]" onClick={() => void openLab(p)}>
                    Overlay
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- custom element

const SWATCHES = [0x2fd6c3, 0xffb02e, 0xff4d6a, 0x5aa9ff, 0xa6e84a, 0xd9dce3, 0xff7a2f, 0x3fca82];

export function CustomElementDialog() {
  const open = useWorkspace((s) => s.panel === "custom");
  const [f, setF] = useState({ symbol: "Xx", name: "Element X", mass: 100, en: 2.5, valence: 4, lonePairs: 0, rcov: 1.2, rvdw: 2.0, color: SWATCHES[0], metal: false });
  const num = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });

  const shape = ["", "", "linear", "trigonal planar", "tetrahedral", "trigonal bipyramidal", "octahedral", "pentagonal bipyramidal"][f.valence + f.lonePairs] ?? "high coordination";

  return (
    <Sheet open={open} from="center" label="Define a custom element" className="float absolute left-1/2 top-1/2 z-40 flex max-h-[calc(100%-24px)] w-[min(460px,calc(100%-24px))] -translate-x-1/2 -translate-y-1/2 flex-col">
      <SheetHeader title="Define a custom element" onClose={() => setPanel("custom")} />
      <form
        className="scroll min-h-0 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (defineElement(f)) setPanel("custom");
        }}
      >
        <p className="mb-3 text-[12.5px] leading-snug text-ink-2">Invent an atom and test the geometry its electrons demand. The kernel treats it like any other element.</p>
        <div className="grid grid-cols-[88px_1fr] gap-2">
          <label className="text-[12px] text-ink-2">
            Symbol
            <input className="field mt-1" value={f.symbol} maxLength={3} onChange={(e) => setF({ ...f, symbol: e.target.value })} required data-testid="custom-symbol" />
          </label>
          <label className="text-[12px] text-ink-2">
            Name
            <input className="field mt-1" value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </label>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-[12px] text-ink-2">
            Atomic mass (u)
            <input className="field num mt-1" type="number" step="0.01" min={0.1} value={f.mass} onChange={num("mass")} />
          </label>
          <label className="text-[12px] text-ink-2">
            Electronegativity
            <input className="field num mt-1" type="number" step="0.01" min={0} max={5} value={f.en} onChange={num("en")} />
          </label>
          <label className="text-[12px] text-ink-2">
            Valence (bonds it forms)
            <input className="field num mt-1" type="number" min={0} max={8} value={f.valence} onChange={num("valence")} data-testid="custom-valence" />
          </label>
          <label className="text-[12px] text-ink-2">
            Lone pairs left over
            <input className="field num mt-1" type="number" min={0} max={3} value={f.lonePairs} onChange={num("lonePairs")} />
          </label>
          <label className="text-[12px] text-ink-2">
            Covalent radius (Å)
            <input className="field num mt-1" type="number" step="0.01" min={0.2} max={3} value={f.rcov} onChange={num("rcov")} />
          </label>
          <label className="text-[12px] text-ink-2">
            Van der Waals radius (Å)
            <input className="field num mt-1" type="number" step="0.01" min={0.5} max={4} value={f.rvdw} onChange={num("rvdw")} />
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-[12px] text-ink-2">Colour</legend>
          <div className="mt-1 flex gap-1.5">
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                className="cell h-8 w-8"
                style={{ background: cpk(c) }}
                data-on={f.color === c}
                aria-pressed={f.color === c}
                aria-label={`Colour ${c.toString(16)}`}
                onClick={() => setF({ ...f, color: c })}
              />
            ))}
          </div>
        </fieldset>
        <label className="mt-3 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={f.metal} onChange={(e) => setF({ ...f, metal: e.target.checked })} className="h-4 w-4 accent-[#f4f4f5]" />
          Behaves like a metal (takes ligands, no automatic hydrogens)
        </label>
        <p className="mt-3 rounded-ctl bg-raised px-3 py-2 text-[12.5px] text-ink-2">
          {f.metal ? "Geometry will follow its coordination number." : f.valence === 0 ? "With no valence it stays a lone atom." : `Fully bonded it should come out ${shape}${f.lonePairs > 0 ? `, with ${f.lonePairs} lone pair${f.lonePairs > 1 ? "s" : ""} shaping it` : ""}.`}
        </p>
        <div className="mt-3 flex justify-end gap-1">
          <button type="button" className="ctl" onClick={() => setPanel("custom")}>
            Cancel
          </button>
          <button className="ctl ctl-solid" data-testid="custom-save">
            Add element
          </button>
        </div>
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- toast

export function Toast() {
  const notice = useWorkspace((s) => s.notice);
  return (
    <div className="pointer-events-none absolute left-1/2 top-4 z-50 w-[min(520px,calc(100%-24px))] -translate-x-1/2" aria-live="polite" role="status">
      {notice && (
        <p key={notice.id} className={`float enter mx-auto w-fit max-w-full px-4 py-2.5 ${notice.kind === "error" ? "!border-alert" : ""}`} data-testid="toast">
          {notice.kind === "error" && <span className="mr-2 font-bold text-alert">Not possible.</span>}
          {notice.text}
        </p>
      )}
    </div>
  );
}
