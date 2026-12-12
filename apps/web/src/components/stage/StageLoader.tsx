"use client";

import dynamic from "next/dynamic";

// WebGL and WebAssembly from the first frame, like the workbench: nothing to prerender.
const Stage = dynamic(() => import("./Stage"), {
  ssr: false,
  loading: () => <main className="fixed inset-0 bg-ground" />,
});

export function StageLoader() {
  return <Stage />;
}
