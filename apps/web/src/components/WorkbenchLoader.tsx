"use client";

import dynamic from "next/dynamic";

// The workbench is WebGL and WebAssembly from the first frame: there is nothing to prerender.
const Workbench = dynamic(() => import("./Workbench"), {
  ssr: false,
  loading: () => (
    <main className="fixed inset-0 grid place-items-center bg-ground">
      <p className="text-[13px] text-ink-2">Loading Valence…</p>
    </main>
  ),
});

export function WorkbenchLoader() {
  return <Workbench />;
}
