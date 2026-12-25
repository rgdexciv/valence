import { Engine, type AtomInfo } from "@/wasm/engine";
import type { ValenceScene } from "@/canvas/scene";

export interface Structure {
  atoms: AtomInfo[];
  bonds: Uint32Array;
  layout: Float32Array | null;
  xyz: Float32Array;
}

/**
 * Flatten a disposable copy. At the last animation frame, folded H atoms
 * coincide with their parents but the source indices are still intact.
 * Ending the unfold would renumber the graph.
 */
function layoutOf(engine: Engine) {
  if (engine.is_flat()) return engine.positions_view().slice();
  const copy = new Engine();
  try {
    copy.import_state(engine.export_state());
    if (!copy.unfold_begin()) return null;
    copy.unfold_morph(1);
    return copy.positions_view().slice();
  } catch {
    // Some imported or custom structures may not have a sketch representation.
    return null;
  } finally {
    copy.free();
  }
}

export function snapshot(scene: ValenceScene): Structure {
  const { engine, views } = scene;
  const atoms = Array.from({ length: views.atoms }, (_, i) => JSON.parse(engine.atom_info(i)) as AtomInfo);
  const layout = layoutOf(engine);
  // Allocations in either engine can move WASM memory.
  scene.sync();
  return { atoms, bonds: views.bonds.slice(), layout, xyz: views.positions.slice() };
}
