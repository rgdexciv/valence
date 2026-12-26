"use client";

import { useEffect, useRef, useState } from "react";
import { Viewport } from "@/canvas/Viewport";
import { PREVIEW, stageFrame, startStage, stopStage, togglePairing, useStage } from "@/remote/stage";
import { applyStage, useWorkspace } from "@/store/workspace";
import { Formula, Mark, PointGroup } from "../ui";
import { QrCode } from "./QrCode";

// This window is a stage from the moment its code loads, before the kernel boots: no autosave,
// no local custom elements, a passive canvas. Until a phone connects the molecule turns slowly.
useWorkspace.setState({ role: "stage", stage: PREVIEW });

const LIVE_URL = "https://valence-rho-eight.vercel.app/stage";

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen().catch(() => {});
}

export default function Stage() {
  const ready = useWorkspace((s) => s.ready);
  const size = useWorkspace((s) => s.stage.size);
  const ground = useWorkspace((s) => s.stage.ground);
  const blank = useWorkspace((s) => s.stage.blank);
  const phase = useStage((s) => s.phase);
  const [cursor, setCursor] = useState(false);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!ready) return;
    applyStage(useWorkspace.getState().stage);
    startStage();
    window.addEventListener("pagehide", stopStage);
    window.addEventListener("pageshow", startStage);
    return () => {
      window.removeEventListener("pagehide", stopStage);
      window.removeEventListener("pageshow", startStage);
      stopStage();
    };
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case "f":
          toggleFullscreen();
          break;
        case "p":
          togglePairing();
          break;
        case "b": {
          if (!["live", "offline"].includes(useStage.getState().phase)) return;
          const s = useWorkspace.getState().stage;
          applyStage({ ...s, blank: !s.blank });
          break;
        }
        case "0":
          stageFrame();
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const presenting = phase === "live" || phase === "offline";
  return (
    <main
      className="stage fixed inset-0 overflow-hidden"
      data-size={size}
      data-ground={ground}
      style={cursor ? { cursor: "default" } : undefined}
      onDoubleClick={toggleFullscreen}
      onMouseMove={() => {
        setCursor(true);
        if (idle.current) clearTimeout(idle.current);
        idle.current = setTimeout(() => setCursor(false), 2500);
      }}
    >
      <div className="absolute inset-0">
        <Viewport stage />
      </div>
      {presenting ? <Overlays /> : <Pairing />}
      {presenting && <CornerCode />}
      <Status />
      <div className="st-blank" data-on={presenting && blank} aria-hidden={!blank} data-testid="stage-blank">
        <div className="opacity-25">
          <Mark size={40} />
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------- before a phone connects

function Pairing() {
  const phase = useStage((s) => s.phase);
  const pairUrl = useStage((s) => s.pairUrl);
  const unreachable = useStage((s) => s.unreachable);
  const controller = useStage((s) => s.controller);
  const local = useStage((s) => s.local);
  const connecting = phase === "connecting";

  return (
    <div className="absolute inset-0">
      <div className="absolute inset-y-0 left-0 w-[68%] bg-gradient-to-r from-black from-35% via-black/80 to-transparent" />
      <div className="relative grid h-full grid-cols-[minmax(0,1fr)_auto] items-center gap-[calc(var(--u)*5)] px-[calc(var(--u)*6)]">
        <div className="st-in max-w-[calc(var(--u)*46)]">
          <div className="flex items-center gap-[calc(var(--u)*0.8)] text-[calc(var(--u)*1.3)] font-bold tracking-[-0.02em]">
            <Mark size={28} />
            Valence Stage
          </div>
          <h1 className="st-title mt-[calc(var(--u)*2.2)] !text-[calc(var(--u)*4.4)]" data-testid="stage-heading">
            {local ? "Opening the workbench…" : connecting ? "Connecting…" : "Scan to present"}
          </h1>
          <p className="st-sub max-w-[calc(var(--u)*38)] !text-[calc(var(--u)*1.55)] leading-snug">
            {connecting && controller
              ? `${controller} is pairing with this screen.`
              : "Your phone becomes the controller. Build, fold and turn molecules there; this screen shows only the chemistry."}
          </p>
          {!local && !connecting && (
            <ol className="mt-[calc(var(--u)*2.4)] space-y-[calc(var(--u)*0.8)] text-[calc(var(--u)*1.3)] text-ink-2">
              {["Open the camera on your phone.", "Point it at the code.", "Tap the link that appears."].map((t, i) => (
                <li key={t} className="flex items-baseline gap-[calc(var(--u)*0.9)]">
                  <span className="num grid size-[calc(var(--u)*2)] shrink-0 place-items-center rounded-full border border-line-strong text-[calc(var(--u)*1)] font-bold text-ink">{i + 1}</span>
                  {t}
                </li>
              ))}
            </ol>
          )}
          {unreachable && !local && (
            <p className="mt-[calc(var(--u)*2)] max-w-[calc(var(--u)*40)] text-[calc(var(--u)*1.05)] leading-snug text-alert">
              This screen is running on localhost, which a phone cannot open. Open {LIVE_URL} on this computer instead.
            </p>
          )}
          <p className="mt-[calc(var(--u)*3)] text-[calc(var(--u)*0.95)] text-ink-3">F full screen · P new code · B blank screen</p>
        </div>
        {!local && (
          <div className="st-in flex flex-col items-center [animation-delay:120ms]">
            {pairUrl && !connecting ? (
              <a href={pairUrl} className="qr w-[calc(var(--u)*25)]" data-testid="pair-link" aria-label="Pairing link" onClick={(e) => e.preventDefault()}>
                <QrCode value={pairUrl} label="Pairing code: scan with your phone" className="block w-full" />
              </a>
            ) : (
              <div className="grid size-[calc(var(--u)*25)] place-items-center rounded-[calc(var(--u)*1.2)] border border-line-strong">
                <span className="dot" data-state="busy" />
              </div>
            )}
            <p className="mt-[calc(var(--u)*1.2)] text-[calc(var(--u)*0.95)] text-ink-3">Single-use code · encrypted end to end</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Pressing P while presenting shows a small code: another phone can take over. */
function CornerCode() {
  const pairUrl = useStage((s) => s.pairUrl);
  if (!pairUrl) return null;
  return (
    <div className="st-in st-edge right-0 top-[calc(var(--u)*3)] flex flex-col items-end gap-[calc(var(--u)*0.6)]">
      <a href={pairUrl} className="qr !p-[calc(var(--u)*0.7)] w-[calc(var(--u)*11)]" data-testid="pair-link" aria-label="Pairing link" onClick={(e) => e.preventDefault()}>
        <QrCode value={pairUrl} label="Pairing code" className="block w-full" />
      </a>
      <span className="st-chip">Scan to take over · P to hide</span>
    </div>
  );
}

// ---------------------------------------------------------------- connection status

function Status() {
  const phase = useStage((s) => s.phase);
  const carrier = useStage((s) => s.carrier);
  const controller = useStage((s) => s.controller);
  if (phase !== "live" && phase !== "offline") return null;
  const how = carrier === "direct" ? "direct link" : carrier === "local" ? "same computer" : "relay";
  // keyed: every change of state shows the chip again, then a live one fades away
  return (
    <StatusChip key={`${phase}:${carrier}`} fade={phase === "live"} phase={phase} carrier={carrier}>
      <span className="dot" data-state={phase === "live" ? "live" : "warn"} />
      {phase === "live" ? `${controller ?? "Controller"} · ${how}` : "Phone not responding"}
    </StatusChip>
  );
}

function StatusChip({ fade, phase, carrier, children }: { fade: boolean; phase: string; carrier: string; children: React.ReactNode }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!fade) return;
    const t = setTimeout(() => setShown(false), 4000);
    return () => clearTimeout(t);
  }, [fade]);
  return (
    <div className={`st-edge right-0 top-0 st-fade ${shown ? "opacity-100" : "opacity-0"}`} data-testid="stage-status" data-phase={phase} data-carrier={carrier}>
      <span className="st-chip">{children}</span>
    </div>
  );
}

// ---------------------------------------------------------------- what the room sees

const CELLS: Record<string, string> = {
  sc: "Simple cubic",
  bcc: "Body-centred cubic",
  fcc: "Face-centred cubic",
  diamond: "Diamond lattice",
  nacl: "Rock salt",
  cscl: "Caesium chloride",
  zns: "Zinc blende",
};

function Overlays() {
  return (
    <>
      <TitleCard />
      <Readout />
      <Details />
      <Caption />
      <Narration />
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
      <div className="st-edge left-0 top-0 max-w-[60%]" data-testid="stage-title">
        <h1 className="st-title">{CELLS[lattice.kind] ?? "Crystal lattice"}</h1>
        <p className="st-sub">
          {binary ? `${sym(lattice.elA)} and ${sym(lattice.elB)}` : sym(lattice.elA)} · a = {lattice.a.toFixed(2)} Å
        </p>
      </div>
    );
  }
  if (!summary || summary.atoms === 0) return null;
  return (
    <div className="st-edge left-0 top-0 max-w-[60%]" data-testid="stage-title">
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
    <div className="st-edge bottom-0 left-0 flex max-w-[46%] flex-wrap gap-x-[calc(var(--u)*2.4)] gap-y-[calc(var(--u)*1)]" data-testid="stage-readout">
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
    <div key={atom ? `a${atom.index}` : `b${bond?.a}-${bond?.b}`} className="st-in st-edge st-card bottom-0 right-0 min-w-[calc(var(--u)*18)]" data-testid="stage-details">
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
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--u)*7.6)] flex justify-center px-[22%]">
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
    <div className="pointer-events-none absolute inset-x-0 top-[calc(var(--u)*2.4)] flex justify-center px-[20%]">
      <p className="st-in st-card st-narrate text-center" data-testid="stage-narration">
        {text}
      </p>
    </div>
  );
}
