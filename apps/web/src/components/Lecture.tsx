import { useState } from "react";
import { cpk, pigment } from "@/lib/swatch";
import { useLayout } from "@/store/layout";
import { useDisplay } from "@/store/display";
import { notify, useWorkspace } from "@/store/workspace";
import { Formula } from "./ui";
import { StructureDiagram } from "./StructureDiagram";

function Caption({ storageKey, initial }: { storageKey: string; initial: string }) {
  const [note, setNote] = useState(() => {
    try { return localStorage.getItem(storageKey) ?? initial; } catch { return initial; }
  });
  const [draft, setDraft] = useState<string | null>(null);
  function save(text: string) {
    setNote(text);
    setDraft(null);
    try { localStorage.setItem(storageKey, text); } catch { notify("Note is only available for this session.", "error"); }
  }

  return (
    <div className="caption">
      <div className="flex items-center justify-between">
        <h2 className="panel-title">Lecture note</h2>
        {draft === null && <button className="ctl" onClick={() => setDraft(note)}>Edit note</button>}
      </div>
      {draft === null ? <p>{note}</p> : (
        <form onSubmit={e => { e.preventDefault(); save(draft.trim()); }}>
          <textarea className="field" aria-label="Lecture note" rows={4} maxLength={1200} autoFocus value={draft} onChange={e => setDraft(e.target.value)} />
          <button className="ctl ctl-solid" type="submit">Save note</button>
          <button className="ctl" type="button" onClick={() => setDraft(null)}>Cancel</button>
          <button className="ctl" type="button" onClick={() => setDraft(initial)}>Restore</button>
        </form>
      )}
    </div>
  );
}

export function Lecture() {
  const atom = useWorkspace(s => s.selection.atom);
  const title = useWorkspace(s => s.title);
  const graph = useWorkspace(s => s.structure);
  const summary = useWorkspace(s => s.summary);
  const smiles = useWorkspace(s => s.smiles);
  const elements = useWorkspace(s => s.elements);
  const mono = useDisplay(s => s.monochrome);
  const { drawing, legend } = useLayout();
  if (!graph || !summary) return <aside className="lecture">Open the Atlas to choose a molecule.</aside>;
  const counts = new Map<number, number>();
  for (const a of graph.atoms) {
    counts.set(a.z, (counts.get(a.z) ?? 0) + 1);
    if (summary.flat && a.implicitH) counts.set(1, (counts.get(1) ?? 0) + a.implicitH);
  }
  const selected = graph.atoms[atom ?? -1];
  const caption = title?.note || (summary.flat
    ? "Fold the sketch to compare its connectivity with the three-dimensional model."
    : "Rotate the model and select an atom to examine its local geometry.");
  const key = "valence.lecture.v1." + smiles;
  return (
    <aside className="lecture scroll">
      <div className="lecture-content">
        <h1>{title?.name ?? <Formula value={summary.formula} charge={summary.charge} />}</h1>
        <div className="lecture-meta">
          <span data-testid="formula" className={!title ? "sr-only" : ""}><Formula value={summary.formula} charge={summary.charge} /></span>
          <span>{summary.mw.toFixed(2)} g/mol</span>
        </div>
        {drawing && <div className="plate"><StructureDiagram /></div>}
        {legend && <ul className="legend">
          {[...counts].map(([z, n]) => {
            const el = elements.find(e => e.z === z);
            return <li key={z}><i style={{ background: cpk(pigment(z, el?.color ?? 0)), filter: mono ? "grayscale(1)" : undefined }} />{el?.name} <b>{n}</b></li>;
          })}
        </ul>}
        {selected && <p className="selected-atom">{selected.sym}{selected.index + 1} · {selected.name} {selected.geometry && " · " + selected.geometry}</p>}
        <Caption key={key} storageKey={key} initial={caption} />
      </div>
    </aside>
  );
}
