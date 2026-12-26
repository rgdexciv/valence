import { useEffect, useState } from "react";
import { useWorkspace } from "@/store/workspace";
import { Formula, PointGroup } from "../ui";

const CELLS: Record<string, string> = {
  sc: "Simple cubic",
  bcc: "Body-centred cubic",
  fcc: "Face-centred cubic",
  diamond: "Diamond lattice",
  nacl: "Rock salt",
  cscl: "Caesium chloride",
  zns: "Zinc blende",
};

export function Overlays() {
  return (
    <>
      <div className="stage-top">
        <TitleCard />
        <Narration />
      </div>
      <div className="stage-bottom">
        <Caption />
        <Readout />
        <Details />
      </div>
    </>
  );
}

function TitleCard() {
  const on = useWorkspace((s) => s.stage.title);
  const title = useWorkspace((s) => s.title);
  const summary = useWorkspace((s) => s.summary);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const lattice = useWorkspace((s) => s.lattice);
  const elements = useWorkspace((s) => s.elements);
  if (!on) return null;
  if (latticeOn) {
    const sym = (z: number) => elements.find((e) => e.z === z)?.sym ?? "";
    const binary = ["nacl", "cscl", "zns"].includes(lattice.kind);
    return (
      <div className="stage-title" data-testid="stage-title">
        <h1 className="st-title">{CELLS[lattice.kind] ?? "Crystal lattice"}</h1>
        <p className="st-sub">
          {binary ? `${sym(lattice.elA)} and ${sym(lattice.elB)}` : sym(lattice.elA)} · a = {lattice.a.toFixed(2)} Å
        </p>
      </div>
    );
  }
  if (!summary || summary.atoms === 0) return null;
  return (
    <div className="stage-title" data-testid="stage-title">
      <h1 className="st-title">{title?.name ?? <Formula value={summary.formula} charge={summary.charge} />}</h1>
      <p className="st-sub">
        {title && (
          <>
            <Formula value={summary.formula} charge={summary.charge} />
            {" · "}
          </>
        )}
        <span className="num">{summary.mw.toFixed(2)}</span> g/mol
        {summary.flat && " · drawn in 2D"}
      </p>
    </div>
  );
}

function Readout() {
  const on = useWorkspace((s) => s.stage.readout);
  const summary = useWorkspace((s) => s.summary);
  const live = useWorkspace((s) => s.live);
  const pointGroup = useWorkspace((s) => s.pointGroup);
  const view = useWorkspace((s) => s.view);
  const orbital = useWorkspace((s) => s.orbital);
  const compare = useWorkspace((s) => s.compare);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const info = useWorkspace((s) => s.lattice.info);
  const showDipole = useWorkspace((s) => s.showDipole);
  if (!on) return null;
  const items: [string, React.ReactNode][] = [];
  if (latticeOn && info) {
    items.push(["Coordination", info.coordination], ["Packing", `${(info.packing * 100).toFixed(1)}%`], ["Density", `${info.density.toFixed(2)} g/cm³`]);
  } else if (summary && !summary.flat && summary.atoms > 0) {
    items.push([live.settled ? "Strain energy" : "Relaxing", <span key="e" className="num">{live.energy.toFixed(1)} kcal/mol</span>]);
    items.push(["Point group", <PointGroup key="pg" value={pointGroup} />]);
    if (showDipole && summary.dipole !== undefined) items.push(["Dipole", `${summary.dipole.toFixed(2)} D`]);
    if (view === "orbital" && orbital.label) items.push([orbital.label, orbital.detail]);
    if (compare.on && compare.rmsd >= 0) items.push(["Moved from ghost", `${compare.rmsd.toFixed(2)} Å · ${compare.dE >= 0 ? "+" : "−"}${Math.abs(compare.dE).toFixed(1)} kcal/mol`]);
  }
  if (items.length === 0) return null;
  return (
    <div className="stage-readout flex flex-wrap gap-x-[calc(var(--u)*2.4)] gap-y-[calc(var(--u)*1)]" data-testid="stage-readout">
      {items.map(([k, v]) => (
        <div key={k}>
          <div className="st-k">{k}</div>
          <div className="st-v">{v}</div>
        </div>
      ))}
    </div>
  );
}

const ORDER = ["", "single", "double", "triple", "aromatic"];

function Details() {
  const on = useWorkspace((s) => s.stage.details);
  const atom = useWorkspace((s) => s.atomInfo);
  const bond = useWorkspace((s) => s.bondInfo);
  const flat = useWorkspace((s) => s.flat);
  if (!on || (!atom && !bond)) return null;
  let head: React.ReactNode;
  const rows: [string, React.ReactNode][] = [];
  if (atom) {
    head = (
      <>
        {atom.name} <span className="text-ink-3">{atom.sym}{atom.index + 1}</span>
      </>
    );
    // a terminal atom has no hybridisation worth teaching from
    if (!flat && atom.hybridisation && atom.geometry !== "terminal") rows.push(["Hybridisation", atom.hybridisation.replace(/(\d)/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)])]);
    if (!flat && atom.geometry) rows.push(["Geometry", atom.geometry]);
    if (atom.lonePairs) rows.push(["Lone pairs", atom.lonePairs]);
    if (atom.charge) rows.push(["Formal charge", `${atom.charge > 0 ? "+" : "−"}${Math.abs(atom.charge)}`]);
    if (!flat && atom.partial !== undefined) rows.push(["Partial charge", `${atom.partial >= 0 ? "+" : "−"}${Math.abs(atom.partial).toFixed(2)}`]);
    rows.push(["Electronegativity", atom.en.toFixed(2)]);
  } else if (bond) {
    head = (
      <>
        {bond.symA}–{bond.symB} <span className="text-ink-3">{ORDER[bond.order] ?? ""} bond</span>
      </>
    );
    if (!flat) rows.push(["Length", `${bond.length.toFixed(3)} Å`]);
    if (bond.ring) rows.push(["In a ring", "yes"]);
    if (!flat) rows.push(["Rotates freely", bond.rotatable ? "yes" : "no"]);
  }
  return (
    <div key={atom ? `a${atom.index}` : `b${bond?.a}-${bond?.b}`} className="st-in st-card stage-details" data-testid="stage-details">
      <div className="text-[calc(var(--u)*1.55)] font-bold tracking-[-0.02em]">{head}</div>
      <div className="mt-[calc(var(--u)*0.6)] space-y-[calc(var(--u)*0.25)]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-[calc(var(--u)*2)] text-[calc(var(--u)*1.1)]">
            <span className="text-ink-2">{k}</span>
            <span className="num font-semibold">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Caption() {
  const on = useWorkspace((s) => s.stage.captionOn);
  const text = useWorkspace((s) => s.stage.caption);
  if (!on || !text.trim()) return null;
  return (
    <div className="stage-description">
      <p key={text} className="st-in st-card st-caption text-center" data-testid="stage-caption">
        {text}
      </p>
    </div>
  );
}

function Narration() {
  const n = useWorkspace((s) => s.narration);
  // C-Br is a bond: write it with an en dash and never break the line inside it
  return n ? <NarrationCard key={n.id} text={n.text.replace(/\b([A-Z][a-z]?)-([A-Z])/g, "$1\u2060–\u2060$2")} /> : null;
}

function NarrationCard({ text }: { text: string }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setShown(false), 6500);
    return () => clearTimeout(t);
  }, []);
  if (!shown) return null;
  return (
    <div className="stage-message">
      <p className="st-in st-card st-narrate text-center" data-testid="stage-narration">
        {text}
      </p>
    </div>
  );
}
