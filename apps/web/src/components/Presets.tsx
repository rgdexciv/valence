import { useState } from "react";
import type { CamPose } from "@/remote/protocol";
import { restoreDisplay, type DisplaySettings, useDisplay } from "@/store/display";
import { useLayout, switchMode } from "@/store/layout";
import { getScene, notify, useWorkspace } from "@/store/workspace";

type Preset = {
  name: string;
  layout: ReturnType<typeof useLayout.getState>;
  display: DisplaySettings;
  camera?: CamPose;
  smiles?: string;
};

const key = "valence.presets.v1";

function readPresets(): Preset[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function Presets() {
  const [presets, setPresets] = useState(readPresets);
  const [name, setName] = useState("");
  const duplicate = presets.some(p => p.name.toLowerCase() === name.trim().toLowerCase());

  function store(next: Preset[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setPresets(next);
      setName("");
    } catch {
      notify("This browser could not save the preset.", "error");
    }
  }

  function save() {
    const scene = getScene();
    if (!scene || !name.trim() || duplicate) return;
    const { flat, smiles } = useWorkspace.getState();
    const camera = flat || scene.busyAnimating() ? undefined : scene.cameraPose();
    store([...presets, { name: name.trim(), layout: useLayout.getState(), display: useDisplay.getState(), camera, smiles }]);
  }

  function apply(preset: Preset) {
    switchMode(preset.layout.mode);
    useLayout.setState(preset.layout);
    useDisplay.setState(restoreDisplay(preset.display, true));
    // Wait for panel widths and the canvas aspect ratio to update.
    const pose = preset.camera;
    if (pose) requestAnimationFrame(() => requestAnimationFrame(() => {
      const same = preset.smiles === useWorkspace.getState().smiles;
      getScene()?.restorePose(same ? pose : { ...pose, t: [0, 0, 0] });
    }));
  }

  return (
    <details className="presets">
      <summary>Workspace presets <span>{presets.length}</span></summary>
      <p>Save the layout, display settings and 3D camera. Applying a preset keeps the current molecule.</p>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); save(); }}>
        <input aria-label="Preset name" className="field min-w-0" placeholder="Preset name" value={name} maxLength={48} onChange={e => setName(e.target.value)} />
        <button className="ctl ctl-solid" disabled={duplicate || !name.trim()}>Save</button>
      </form>
      {duplicate && <p role="status">Choose a different name.</p>}
      {presets.map(p => (
        <div key={p.name} className="mt-2 flex items-center gap-1">
          <button className="row min-w-0 flex-1 px-2 py-1 text-left" aria-label={`Apply ${p.name}`} onClick={() => apply(p)}>
            <strong className="block truncate">{p.name}</strong>
            <span className="text-xs text-ink-3">{p.layout.mode}</span>
          </button>
          <button className="ctl" aria-label={`Remove ${p.name}`} onClick={() => store(presets.filter(item => item !== p))}>Remove</button>
        </div>
      ))}
    </details>
  );
}
