import { useRef } from "react";
import { sizes, useLayout } from "@/store/layout";

type Pane = "tools" | "inspector" | "diagram" | "table" | "slide";
const bounds: Record<Pane, [number, number]> = {
  tools: [246, 352], inspector: [266, 400], diagram: [22, 53], table: [20, 48], slide: [25, 48],
};

/** Panel widths in pixels for editing tools, percentages for the split views. */
export function Divider({ pane }: { pane: Pane }) {
  const value = useLayout(s => s[pane]);
  const start = useRef({ pos: 0, value: 0, ratio: 1 });
  const [min, max] = bounds[pane];
  const vertical = pane !== "table";
  const direction = pane === "inspector" || !vertical ? -1 : 1;
  const px = max > 100;
  const resize = (n: number) => useLayout.setState({ [pane]: Math.max(min, Math.min(max, Math.round(n))) });
  return (
    <div className={`divider divider-${pane}`} role="separator" tabIndex={0} aria-label={`Resize ${pane}`}
      title="Drag or use arrow keys to resize. Double-click to reset."
      aria-orientation={vertical ? "vertical" : "horizontal"} aria-valuemin={min} aria-valuemax={max}
      aria-valuenow={value} aria-valuetext={`${value}${px ? "px" : "%"}`}
      onDoubleClick={() => resize(sizes[pane])}
      onKeyDown={e => {
        const delta = e.key === (vertical ? "ArrowLeft" : "ArrowUp") ? -1 : e.key === (vertical ? "ArrowRight" : "ArrowDown") ? 1 : 0;
        if (!delta && e.key !== "Home") return;
        e.preventDefault();
        resize(delta ? value + direction * delta * (px ? 8 : 1) : sizes[pane]);
      }}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const parent = e.currentTarget.parentElement!;
        start.current = { pos: vertical ? e.clientX : e.clientY, value,
          ratio: px ? 1 : 100 / (vertical ? parent.clientWidth : parent.clientHeight) };
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const { pos, value, ratio } = start.current;
        resize(value + ((vertical ? e.clientX : e.clientY) - pos) * direction * ratio);
      }}
    />
  );
}
