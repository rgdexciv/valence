import { useEffect, useRef, useState } from "react";
import { Vector3 } from "three";
import { useDisplay } from "@/store/display";
import { download } from "@/lib/download";
import { getScene, useWorkspace } from "@/store/workspace";
import { StructureDiagram } from "./StructureDiagram";
import type { AtomInfo } from "@/wasm/engine";

const id = (a: AtomInfo) => a.sym + (a.index + 1);

function measure(indices: number[]) {
  const scene = getScene();
  if (!scene || indices.some(i => i >= scene.engine.atom_count())) return "";
  const [a, b, c, d] = indices;
  const { engine } = scene;
  const xyz = engine.positions_view();
  const position = (i: number) => new Vector3().fromArray(xyz, i * 3);
  if (indices.length === 2) return position(a).distanceTo(position(b)).toFixed(3) + " Å";
  const first = position(a).sub(position(b));
  const axis = position(c).sub(position(b));
  if (Math.min(first.lengthSq(), axis.lengthSq()) < 1e-12) return "Undefined";
  if (indices.length === 4) {
    // Collinear triples do not define a plane. atan2(0, 0) would give a spurious zero.
    const last = position(d).sub(position(c));
    axis.normalize();
    if (Math.min(first.projectOnPlane(axis).lengthSq(), last.projectOnPlane(axis).lengthSq()) < 1e-12) return "Undefined";
  }
  const value = indices.length === 3 ? engine.measure_angle(a, b, c) : engine.measure_dihedral(a, b, c, d);
  return Number.isFinite(value) ? value.toFixed(2) + "°" : "Undefined";
}

function Measurement({ flat }: { flat: boolean }) {
  const annotations = useDisplay(s => s.annotations);
  const [count, setCount] = useState(0);
  const [marks, setMarks] = useState<number[]>([]);
  const [value, setValue] = useState("");
  const graph = useWorkspace(s => s.structure);

  useEffect(() => {
    const scene = getScene();
    scene?.setMeasurement(marks, annotations ? value : "");
    return () => scene?.setMeasurement([]);
  }, [marks, annotations, value]);

  useEffect(() => {
    if (!count) return;
    let picks: number[] = [];
    return useWorkspace.subscribe((s, prev) => {
      if (s.smiles !== prev.smiles || s.summary?.atoms !== prev.summary?.atoms) {
        picks = [];
        setMarks(picks);
        setValue("");
      }
      if (s.selection !== prev.selection && s.selection.atom !== null) {
        const i = s.selection.atom;
        if (picks.length === count) picks = [];
        if (!picks.includes(i)) picks = [...picks, i];
        setMarks(picks);
        setValue(picks.length === count ? measure(picks) : "");
      } else if (s.live !== prev.live && picks.length === count) setValue(measure(picks));
    });
  }, [count]);

  function change(next: number) {
    setMarks([]);
    setValue("");
    setCount(next);
  }

  return (
    <>
      <div className="pane-head">
        <h2>Structure</h2>
        {!flat && <select aria-label="Measurement" value={count} onChange={e => change(Number(e.target.value))}>
          <option value="0">Inspect</option>
          <option value="2">Distance</option>
          <option value="3">Angle</option>
          <option value="4">Dihedral</option>
        </select>}
      </div>
      <div className="diagram-paper"><StructureDiagram marks={marks} /></div>
      {!flat && (
        <div className="reading" aria-live="polite">
          {!count ? "Select an atom or choose a measurement." : <>
            <span>{marks.map(i => graph?.atoms[i] ? id(graph.atoms[i]) : "").join(" – ")}
              {marks.length < count && `  Pick atom ${marks.length + 1} of ${count}`}</span>
            <strong>{value}</strong>
            <button className="ctl" onClick={() => change(0)}>Done</button>
          </>}
        </div>
      )}
    </>
  );
}

export function AnalysisPane() {
  const flat = useWorkspace(s => s.flat);
  return <section className="analysis-pane"><Measurement key={String(flat)} flat={flat} /></section>;
}

export function Coordinates() {
  const graph = useWorkspace(s => s.structure);
  const selected = useWorkspace(s => s.selection.atom);
  const flat = useWorkspace(s => s.flat);
  const current = useRef<HTMLTableRowElement>(null);
  const [places, setPlaces] = useState(3);
  const [heavy, setHeavy] = useState(false);
  const [live, setLive] = useState<Float32Array | null>(null);

  useEffect(() => useWorkspace.subscribe((s, prev) => {
    if (s.structure !== prev.structure) setLive(null);
    else if (s.live !== prev.live && getScene()) setLive(getScene()!.engine.positions_view().slice());
  }), []);
  useEffect(() => { current.current?.scrollIntoView({ block: "nearest" }); }, [selected]);

  const xyz = live ?? graph?.xyz;
  const rows = graph?.atoms.filter(a => !heavy || a.z !== 1) ?? [];
  const headings = ["Atom", "Element", "Geometry", "x (Å)", "y (Å)", "z (Å)", "Partial charge (e)"];
  const cells = (a: AtomInfo) => [
    id(a), a.name, a.geometry || "—",
    ...[0, 1, 2].map(k => xyz?.[a.index * 3 + k]?.toFixed(places) ?? "—"),
    a.partial?.toFixed(places) ?? "—",
  ];
  function exportCsv() {
    const quote = (v: string) => '"' + v.replaceAll('"', '""') + '"';
    const csv = [headings, ...rows.map(cells)].map(r => r.map(quote).join(",")).join("\r\n");
    download(new Blob([csv], { type: "text/csv;charset=utf-8" }), "valence-coordinates.csv");
  }

  return (
    <section className="coordinates">
      <div className="pane-head">
        <h2>{flat ? "Sketch" : "Coordinates"} <span>{rows.length}</span></h2>
        <label><input type="checkbox" checked={heavy} onChange={e => setHeavy(e.target.checked)} /> Heavy only</label>
        <select aria-label="Decimal places" value={places} onChange={e => setPlaces(Number(e.target.value))}>
          {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n} dp</option>)}
        </select>
        <button className="ctl" onClick={exportCsv} disabled={!rows.length} aria-label="Export coordinates CSV">↓ CSV</button>
      </div>
      <div className="scroll">
        <table aria-label="Atomic coordinates">
          <thead><tr>{headings.map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
          <tbody>{rows.map(a => (
            <tr key={a.index} data-selected={selected === a.index} ref={selected === a.index ? current : null} onClick={() => getScene()?.select(a.index, null)}>
              {cells(a).map((v, k) => <td key={k}>{k === 0 ? <button aria-pressed={selected === a.index}>{v}</button> : v}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
