import { useState } from "react";
import { useLayout, sizes } from "@/store/layout";
import { download } from "@/lib/download";
import { defaults, type DisplaySettings, useDisplay } from "@/store/display";
import { getScene, notify, setPanel, useWorkspace } from "@/store/workspace";
import { Presets } from "./Presets";
import { Sheet, SheetHeader } from "./ui";

const set = useDisplay.setState;

export function Slider({ label, value, unit, min, max, step = 1, onChange }: {
  label: string; value: number; unit: string; min: number; max: number; step?: number; onChange: (n: number) => void;
}) {
  return (
    <label className="slider">
      {label}<output>{value}{unit}</output>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => onChange(e.target.valueAsNumber)} />
    </label>
  );
}

export function Settings() {
  const d = useDisplay();
  const layout = useLayout();
  const open = useWorkspace(s => s.panel === "settings");
  const lattice = useWorkspace(s => s.latticeOn);
  const flat = useWorkspace(s => s.flat) && !lattice;
  const gridKey = layout.mode === "Lecture" && !lattice ? "lectureGrid" : "grid";
  const [busy, setBusy] = useState(false);

  async function exportFigure() {
    const scene = getScene();
    if (!scene) return;
    setBusy(true);
    try {
      download(await scene.exportPng(d.resolution), "valence-model.png");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not export figure.", "error");
    } finally {
      setBusy(false);
    }
  }

  function toggle(key: "hydrogens" | "monochrome" | "axes" | "rulers" | "coordinates" | "annotations" | "scale" | "stereo", label: string) {
    return <label>{label}<input type="checkbox" checked={d[key]} onChange={e => set({ [key]: e.target.checked })} /></label>;
  }

  return (
    <Sheet open={open} from="right" label="Display settings" className="settings absolute inset-y-0 right-0 z-40 flex flex-col border-l border-line">
      <SheetHeader title="Display" onClose={() => setPanel("settings")}>
        <button className="ctl" onClick={() => { set(defaults); useLayout.setState({ ...sizes, drawing: true, legend: true }); }}>Reset</button>
      </SheetHeader>
      <div className="scroll min-h-0 flex-1">
        {!lattice && <Presets />}
        {layout.mode === "Lecture" && !lattice && (
          <section>
            <h3>Lecture</h3>
            <Slider label="Text size" min={80} max={150} step={5} value={layout.typeSize} unit="%" onChange={typeSize => useLayout.setState({ typeSize })} />
            <label>Structure drawing<input type="checkbox" checked={layout.drawing} onChange={e => useLayout.setState({ drawing: e.target.checked })} /></label>
            <label>Element counts<input type="checkbox" checked={layout.legend} onChange={e => useLayout.setState({ legend: e.target.checked })} /></label>
          </section>
        )}
        {!flat && <section>
          <h3>Model</h3>
          <Slider label="Atom radius" min={50} max={160} step={5} value={d.atoms} unit="%" onChange={atoms => set({ atoms })} />
          {!lattice && <>
            <Slider label="Bond width" min={40} max={180} step={5} value={d.bonds} unit="%" onChange={bonds => set({ bonds })} />
            <label>Atom labels
              <select className="field" value={d.labels} onChange={e => set({ labels: e.target.value as DisplaySettings["labels"] })}>
                <option value="off">Off</option><option value="hetero">Heteroatoms</option>
                <option value="heavy">Heavy atoms</option><option value="all">All atoms</option>
              </select>
            </label>
            {toggle("hydrogens", "Show hydrogen atoms")}
          </>}
          {toggle("monochrome", "Monochrome model")}
        </section>}
        <section>
          <h3>Guides</h3>
          {!flat && <>
            <label>Background
              <select className="field" aria-keyshortcuts="g" value={d[gridKey] ? d.pattern : "plain"}
                onChange={e => {
                  const pattern = e.target.value;
                  if (pattern === "lines" || pattern === "dots") set({ [gridKey]: true, pattern });
                  else set({ [gridKey]: false });
                }}>
                <option value="lines">Graph paper</option>
                <option value="dots">Dots</option>
                <option value="plain">Plain white</option>
              </select>
            </label>
            {d[gridKey] && <Slider label="Grid contrast" min={10} max={100} step={5} value={d.contrast} unit="%" onChange={contrast => set({ contrast })} />}
            <p className="mb-2 text-xs text-ink-3">
              Press <kbd>G</kbd> to toggle the grid.
              {d[gridKey] && d.pattern === "lines" && " Each large square spans one scale bar at the camera’s focus depth."}
            </p>
          </>}
          {(layout.mode !== "Lecture" || lattice) && <>
            {toggle("rulers", "Edge rulers (R)")}
            {toggle("coordinates", "Cursor coordinates (C)")}
            {!lattice && toggle("annotations", "Analysis annotations")}
            <p className="mb-2 text-xs text-ink-3">Rulers show distances from the view centre. XYZ shows the atom centre or the point on the focus plane in Å.</p>
          </>}
          {toggle("axes", "Orientation axes")}
          {toggle("scale", "Scale bar")}
          {!lattice && toggle("stereo", "Stereochemistry")}
        </section>
        {!flat && <>
          <section>
            <h3>Camera</h3>
            <div className="seg">
              {(["x", "y", "z"] as const).map(axis => <button key={axis} onClick={() => getScene()?.align(axis)}>View {axis.toUpperCase()}</button>)}
            </div>
            <Slider label="Rotation speed" min={0.2} max={6} step={0.2} value={d.speed} unit=" rpm" onChange={speed => set({ speed })} />
          </section>
          <section>
            <h3>Figure export</h3>
            <label>Long edge
              <select className="field" value={d.resolution} onChange={e => set({ resolution: Number(e.target.value) })}>
                {[1600, 2400, 3000].map(n => <option key={n} value={n}>{n} px</option>)}
              </select>
            </label>
            <button className="ctl ctl-solid mt-3 w-full" disabled={busy} onClick={exportFigure}>{busy ? "Rendering…" : "Export model PNG"}</button>
            <p className="mt-2 text-xs text-ink-3">Current view on white, without labels or guides.</p>
          </section>
        </>}
        <p className="p-4 text-xs text-ink-3">Preferences are saved in this browser.</p>
      </div>
    </Sheet>
  );
}
