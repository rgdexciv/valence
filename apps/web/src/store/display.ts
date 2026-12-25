import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { LabelMode } from "@/remote/protocol";

export const defaults = {
  atoms: 100,
  bonds: 100,
  hydrogens: true,
  monochrome: false,
  grid: false,
  axes: true,
  scale: true,
  stereo: true,
  labels: "off" as LabelMode,
  speed: 1.6,
  resolution: 3000,
};

export type DisplaySettings = typeof defaults;

export const useDisplay = create(
  persist(() => ({ ...defaults }), { name: "valence.display.v1" }),
);
