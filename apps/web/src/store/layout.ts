import { create } from "zustand";
import { persist } from "zustand/middleware";
import { setLattice, setTool, useWorkspace } from "./workspace";

export const modes = ["Research", "Analysis", "Lecture"] as const;
export type Mode = typeof modes[number];

export const sizes = {
  tools: 272, inspector: 308, diagram: 35, table: 31, slide: 34, typeSize: 100,
};

export const useLayout = create(
  persist(() => ({ ...sizes, mode: "Research" as Mode, legend: true, drawing: true }), { name: "valence.layout.v1" }),
);

export function switchMode(mode: Mode) {
  if (useWorkspace.getState().latticeOn) setLattice(null);
  useWorkspace.setState({ panel: null, focus: false, dockOpen: false, inspectorOpen: false });
  setTool("select");
  useLayout.setState({ mode });
}
