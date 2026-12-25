import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { LabelMode } from "@/remote/protocol";

export const defaults = {
  atoms: 100,
  bonds: 100,
  hydrogens: true,
  monochrome: false,
  grid: true,
  lectureGrid: false,
  pattern: "lines" as "lines" | "dots",
  contrast: 50,
  rulers: true,
  coordinates: true,
  annotations: true,
  axes: true,
  scale: true,
  stereo: true,
  labels: "off" as LabelMode,
  speed: 1.6,
  resolution: 3000,
};

export type DisplaySettings = typeof defaults;

// The original display settings had a single, opt-in dot grid.
// Keep explicit dot grids and the exact visibility of older named presets.
export function restoreDisplay(saved: Partial<DisplaySettings>, preset = false): DisplaySettings {
  if (saved.pattern) return { ...defaults, ...saved };
  return { ...defaults, ...saved, grid: preset ? !!saved.grid : true, pattern: saved.grid ? "dots" : "lines" };
}

export const useDisplay = create(
  persist(() => ({ ...defaults }), {
    name: "valence.display.v1",
    merge: saved => restoreDisplay((saved ?? {}) as Partial<DisplaySettings>),
  }),
);
