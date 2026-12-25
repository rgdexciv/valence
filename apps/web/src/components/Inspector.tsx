"use client";

import { useEffect, useRef } from "react";
import type { MetalCentre } from "@/wasm/engine";
import { deleteSelection, getScene, ringFlip, setBondOrder, setCharge, setIsotope, toggleDipole, useWorkspace } from "@/store/workspace";
import { StructureDiagram } from "./StructureDiagram";
import { Icon, PointGroup, Row, Section } from "./ui";

const TERMS: { label: string; color: string }[] = [
  { label: "Bond stretch", color: "#21262c" },
  { label: "Angle bend", color: "#4c5660" },
  { label: "Torsion", color: "#67727e" },
  { label: "Out of plane", color: "#88939e" },
  { label: "Steric clash", color: "#adb5bc" },
];

export function Inspector() {
  const flat = useWorkspace((s) => s.flat);
  const summary = useWorkspace((s) => s.summary);
  const live = useWorkspace((s) => s.live);
  const pointGroup = useWorkspace((s) => s.pointGroup);
  const atomInfo = useWorkspace((s) => s.atomInfo);
  const bondInfo = useWorkspace((s) => s.bondInfo);
  const profile = useWorkspace((s) => s.profile);
  const twist = useWorkspace((s) => s.twist);
  const showDipole = useWorkspace((s) => s.showDipole);
  const open = useWorkspace((s) => s.inspectorOpen);
  const ready = useWorkspace((s) => s.ready);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const focus = useWorkspace((s) => s.focus);
  const details = useRef<HTMLDivElement>(null);
  const trace = useRef<HTMLCanvasElement>(null);

  // re-attach when the panel opens too: a hidden canvas has no size to draw into
  useEffect(() => {
    if (!ready || flat) return;
    getScene()?.attachTrace(trace.current);
    return () => getScene()?.attachTrace(null);
  }, [ready, flat, open, focus, latticeOn]);

  if (latticeOn) return null;
  const s = summary;
  const empty = !s || s.atoms === 0;
  const energy = live.settled ? (s?.energy ?? 0) : live.energy;
  const terms = s?.terms ?? [];
  const positive = terms.slice(0, 5).map((t) => Math.max(t, 0));
  const total = positive.reduce((a, b) => a + b, 0);

  return (
    <aside
      aria-label="Molecule inspector"
      className={`dock inspector z-10 flex-col max-xl:absolute max-xl:bottom-0 max-xl:right-0 max-xl:z-30 max-md:inset-x-0 max-md:max-h-[62%] max-md:border-t md:w-[306px] md:shrink-0 md:border-l md:max-xl:top-0 ${open ? "max-xl:flex" : "max-xl:hidden"} ${focus ? "xl:hidden" : "xl:flex"}`}
    >
      <div className="scroll min-h-0 flex-1">
        <section className="px-4 py-4">
          <h2 className="label mb-3 flex items-center gap-2"><Icon.inspect />Inspector</h2>
          {empty ? (
            <p className="text-ink-2">Pick an element and click the grid, or paste a SMILES string below.</p>
          ) : (
            <>
              {!flat && <div className="sketch-preview"><StructureDiagram /></div>}
              {(atomInfo || bondInfo) && (
                <button className="ctl ctl-quiet mb-3 w-full" onClick={() => details.current?.scrollIntoView({ block: "start" })}>
                  {atomInfo ? `${atomInfo.name} · ${atomInfo.sym}${atomInfo.index + 1}` : "Selected bond"}
                  <span className="ml-auto">Details ↓</span>
                </button>
              )}
              <div className="properties">
                <div>Atoms<strong>{s.atoms}</strong></div>
                <div>Bonds<strong>{s.bonds}</strong></div>
                <div>Charge<strong>{s.charge > 0 ? "+" : ""}{s.charge}</strong></div>
              </div>
              {s.components > 1 && <p className="mt-2 text-ink-2">{s.components} molecules</p>}
              {flat && <p className="mt-3 text-ink-2">Hydrogens are implied. Fold the sketch to inspect its 3D geometry.</p>}
            </>
          )}
        </section>

        {!flat && !empty && (
          <>
            <Section
              title="Strain energy"
              action={
                <span className="solver" data-settled={live.settled} data-testid="solver-state">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {live.settled ? "At rest" : "Relaxing"}
                </span>
              }
            >
              <div className="flex items-baseline gap-1.5">
                <span className="num text-[34px] font-semibold leading-none tracking-[-0.03em]" data-testid="energy">
                  {energy.toFixed(2)}
                </span>
                <span className="text-[12px] text-ink-2">kcal/mol</span>
              </div>
              <canvas ref={trace} className="trace mt-3 h-16 w-full" aria-label="Energy while the solver relaxes the molecule" role="img" />
              {total > 0.005 && (
                <>
                  <div className="mt-4 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-ground" aria-hidden="true">
                    {positive.map((t, i) => (
                      <span key={i} style={{ width: `${(t / total) * 100}%`, background: TERMS[i].color }} />
                    ))}
                  </div>
                  <ul className="mt-3 space-y-1.5">
                    {TERMS.map((t, i) => (
                      <li key={t.label} className="flex items-center gap-2 text-[12.5px]">
                        <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                        <span className="text-ink-2">{t.label}</span>
                        <span className="num ml-auto">{(terms[i] ?? 0).toFixed(2)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="mt-2 text-[11.5px] leading-snug text-ink-3">Force-field estimate. Compare only shapes of the same molecule.</p>
            </Section>

            <Section title="Geometry">
              <Row label="Point group">
                <span className="num" data-testid="point-group">
                  <PointGroup value={pointGroup} />
                </span>
              </Row>
              <Row label="Dipole moment">
                <span className="num">{(s.dipole ?? 0).toFixed(2)} D</span>
              </Row>
              <button className="ctl ctl-quiet mt-1.5 w-full text-[12.5px]" data-on={showDipole} aria-pressed={showDipole} onClick={toggleDipole}>
                {showDipole ? "Hide dipole arrow" : "Show dipole arrow toward δ−"}
              </button>
            </Section>

            {(s.stereo?.length || s.ez?.length) ? (
              <Section title="Stereochemistry">
                <div className="flex flex-wrap gap-1">
                  {s.stereo?.map((c) => (
                    <button key={`a${c.atom}`} className="ctl ctl-quiet !min-h-7 !px-2 text-[12px]" onClick={() => getScene()?.select(c.atom, null)}>
                      <span className="num font-bold">{c.label}</span> atom {c.atom + 1}
                    </button>
                  ))}
                  {s.ez?.map((c) => (
                    <button key={`b${c.a}-${c.b}`} className="ctl ctl-quiet !min-h-7 !px-2 text-[12px]" onClick={() => getScene()?.select(-1, [c.a, c.b])}>
                      <span className="num font-bold">{c.label}</span> bond {c.a + 1}–{c.b + 1}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11.5px] text-ink-3">Labels follow the 3D shape live: invert a centre and R becomes S.</p>
              </Section>
            ) : null}

            {s.rings && s.rings.length > 0 && (
              <Section title="Rings">
                <ul className="space-y-1">
                  {s.rings.map((r, i) => {
                    const flippable = r.size >= 5 && !r.label.startsWith("aromatic") && !r.label.startsWith("planar");
                    return (
                      <li key={i} className="flex items-center gap-2 text-[13px]">
                        <span className="num text-ink-2">{r.size}</span>
                        <span className="min-w-0 flex-1 truncate">{r.label.replace(" A)", " Å)")}</span>
                        {flippable && (
                          <button className="ctl ctl-quiet !min-h-7 !px-2 text-[12px]" onClick={() => ringFlip(r.atom)} data-testid="ring-flip">
                            Flip
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Section>
            )}

            {s.metals?.map((m) => <Metal key={m.atom} m={m} />)}
          </>
        )}

        <div ref={details} />
        {atomInfo && (
          <Section
            title={`Atom ${atomInfo.index + 1}`}
            action={
              <button className="ctl !min-h-7 !px-2" onClick={deleteSelection} aria-label="Delete this atom" title="Delete this atom">
                <Icon.trash />
              </button>
            }
          >
            <p className="mb-1 text-[15px] font-semibold">
              {atomInfo.name} <span className="font-normal text-ink-2">({atomInfo.sym})</span>
            </p>
            {atomInfo.geometry && <Row label="Geometry">{atomInfo.geometry}</Row>}
            {atomInfo.hybridisation && (
              <Row label="Hybridisation">
                <span className="num">{atomInfo.hybridisation.replace(/(\d)/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)])}</span>
              </Row>
            )}
            {atomInfo.lonePairs !== undefined && <Row label="Lone pairs">{atomInfo.lonePairs}</Row>}
            {atomInfo.partial !== undefined && (
              <Row label="Partial charge">
                <span className="num">
                  {atomInfo.partial > 0 ? "+" : ""}
                  {atomInfo.partial.toFixed(3)}
                </span>
              </Row>
            )}
            <Row label="Electronegativity">
              <span className="num">{atomInfo.en > 0 ? atomInfo.en.toFixed(2) : "none"}</span>
            </Row>
            <div className="mt-2 flex items-center gap-1">
              <span className="text-[13px] text-ink-2">Formal charge</span>
              <button className="ctl ctl-quiet ml-auto !min-h-8 !px-2.5" onClick={() => setCharge(atomInfo.index, atomInfo.charge - 1)} aria-label="Lower the charge">
                −
              </button>
              <span className="num w-7 text-center">{atomInfo.charge > 0 ? `+${atomInfo.charge}` : atomInfo.charge}</span>
              <button className="ctl ctl-quiet !min-h-8 !px-2.5" onClick={() => setCharge(atomInfo.index, atomInfo.charge + 1)} aria-label="Raise the charge">
                +
              </button>
            </div>
            <label className="mt-2 flex items-center gap-2 text-[13px] text-ink-2">
              Isotope mass number
              <input
                className="field num ml-auto !w-20"
                type="number"
                min={0}
                max={400}
                placeholder="natural"
                value={atomInfo.isotope || ""}
                onChange={(e) => setIsotope(atomInfo.index, Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </Section>
        )}

        {bondInfo && (
          <Section
            title="Bond"
            action={
              <button className="ctl !min-h-7 !px-2" onClick={deleteSelection} aria-label="Break this bond" title="Break this bond">
                <Icon.trash />
              </button>
            }
          >
            <p className="mb-1 text-[15px] font-semibold">
              {bondInfo.symA}
              {bondInfo.order === 2 ? "=" : bondInfo.order === 3 ? "≡" : "–"}
              {bondInfo.symB}
              {bondInfo.order === 1.5 && <span className="ml-2 text-[13px] font-normal text-ink-2">aromatic</span>}
            </p>
            <Row label="Length">
              <span className="num">{bondInfo.length.toFixed(3)} Å</span>
            </Row>
            {bondInfo.order !== 1.5 && (
              <div className="mt-1.5 flex items-center gap-1">
                <span className="text-[13px] text-ink-2">Order</span>
                <div className="ml-auto flex gap-0.5">
                  {[1, 2, 3].map((o) => (
                    <button key={o} className="ctl ctl-quiet !min-h-8 !px-3" data-on={bondInfo.order === o} aria-pressed={bondInfo.order === o} onClick={() => setBondOrder(bondInfo.a, bondInfo.b, o)}>
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!flat && profile && profile.length === 72 && <Torsion profile={profile} angle={twist ? twist.angle : null} />}
            {!flat && !bondInfo.rotatable && bondInfo.order === 1 && <p className="mt-2 text-[12px] text-ink-3">{bondInfo.ring ? "Ring bonds cannot spin. Try a ring flip." : "Nothing to rotate against at one end."}</p>}
          </Section>
        )}
      </div>
    </aside>
  );
}

/** Rigid-rotor energy profile around the selected bond, with the live dihedral marked. */
function Torsion({ profile, angle }: { profile: number[]; angle: number | null }) {
  const cap = Math.min(Math.max(...profile), 25);
  const W = 268;
  const H = 76;
  const x = (k: number) => (k / 72) * W;
  const y = (e: number) => H - 6 - (Math.min(e, cap) / Math.max(cap, 0.01)) * (H - 14);
  const d = profile.map((e, k) => `${k === 0 ? "M" : "L"}${x(k).toFixed(1)} ${y(e).toFixed(1)}`).join(" ") + ` L${W} ${y(profile[0]).toFixed(1)}`;
  const barrier = Math.max(...profile);
  const mark = angle === null ? null : ((angle + 180) / 360) * W;
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between">
        <span className="label">Rotation barrier</span>
        <span className="num text-[12.5px]">{barrier > 99 ? "> 99" : barrier.toFixed(1)} kcal/mol</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={`Energy against dihedral angle; barrier ${barrier.toFixed(1)} kilocalories per mole`}>
        <line x1="0" y1={H - 6} x2={W} y2={H - 6} stroke="#1519214d" />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={f * W} y1={H - 9} x2={f * W} y2={H - 3} stroke="#1519214d" />
        ))}
        <path d={d} fill="none" stroke="#21262c" strokeWidth="1.6" strokeLinejoin="round" />
        {mark !== null && (
          <>
            <line x1={mark} y1="2" x2={mark} y2={H - 6} stroke="#8e3838" strokeWidth="1.4" />
            <circle cx={mark} cy={y(profile[Math.min(71, Math.max(0, Math.round(((angle! + 180) / 360) * 72)))])} r="3.4" fill="#8e3838" />
          </>
        )}
      </svg>
      <div className="num flex justify-between text-[10.5px] text-ink-3">
        <span>−180°</span>
        <span>0°</span>
        <span>180°</span>
      </div>
      <p className="mt-1 text-[11.5px] text-ink-3">Use the Twist tool and drag across the bond. Wells are staggered, peaks are eclipsed.</p>
    </div>
  );
}

/** Coordination summary and crystal-field splitting diagram for one metal centre. */
function Metal({ m }: { m: MetalCentre }) {
  const lo = Math.min(...m.levels.map((l) => l.e));
  const hi = Math.max(...m.levels.map((l) => l.e));
  const span = Math.max(hi - lo, 0.2);
  // to scale, except that levels too close to read apart are nudged to a legible distance
  const at = new Map<number, number>();
  let last = -Infinity;
  for (const l of [...m.levels].sort((a, b) => b.e - a.e)) {
    last = Math.max(16 + (1 - (l.e - lo) / span) * 70, last + 25);
    at.set(l.e, last);
  }
  const H = last + 10;
  const y = (e: number) => at.get(e) ?? 0;
  const roman = ["0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
  const ox = m.oxidation >= 0 && m.oxidation < roman.length ? roman[m.oxidation] : String(m.oxidation);
  return (
    <Section title={`${m.sym} centre`}>
      <p className="text-[15px] font-semibold">
        {m.sym}({ox}), d<sup>{m.d}</sup>
      </p>
      <Row label="Geometry">{m.geometry}</Row>
      <Row label="Coordination number">{m.cn}</Row>
      <Row label="Unpaired electrons">
        {m.unpaired} <span className="text-ink-2">({m.spin})</span>
      </Row>
      <Row label="Spin-only moment">
        <span className="num">{m.moment.toFixed(2)} μB</span>
      </Row>
      {m.levels.length > 1 && (
        <>
          <svg viewBox={`0 0 268 ${H}`} className="mt-2 w-full" role="img" aria-label={`d orbital splitting in a ${m.geometry} field`}>
            {m.levels.map((l) => {
              const w = 30;
              const gap = 8;
              const x0 = 150 - (l.orbitals * (w + gap) - gap) / 2;
              return (
                <g key={l.label}>
                  <text x="6" y={y(l.e) + 4} fill="#555e67" fontSize="11.5" fontWeight="600">
                    {l.label.replace(/2/g, "²")}
                  </text>
                  {Array.from({ length: l.orbitals }, (_, k) => {
                    // fill singly first, then pair
                    const e = k < l.electrons ? (k + l.orbitals < l.electrons ? 2 : 1) : 0;
                    const x = x0 + k * (w + gap);
                    return (
                      <g key={k}>
                        <line x1={x} y1={y(l.e)} x2={x + w} y2={y(l.e)} stroke="#84848d" strokeWidth="1.6" />
                        {e >= 1 && <path d={`M${x + 10} ${y(l.e) - 2} v-11 m-3 3 l3 -3 l3 3`} stroke="#21262c" strokeWidth="1.5" fill="none" />}
                        {e === 2 && <path d={`M${x + 20} ${y(l.e) - 13} v11 m-3 -3 l3 3 l3 -3`} stroke="#21262c" strokeWidth="1.5" fill="none" />}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
          <p className="num mt-1 text-[12px] text-ink-2">CFSE {m.cfse.toFixed(2)} Δₒ</p>
        </>
      )}
    </Section>
  );
}
