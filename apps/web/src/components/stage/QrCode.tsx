"use client";

import { useMemo } from "react";
import { encode } from "uqr";

/** A QR code as one SVG path, dark on white. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { d, size } = useMemo(() => {
    const qr = encode(value, { ecc: "M", border: 4 });
    let path = "";
    qr.data.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        if (!row[x]) {
          x++;
          continue;
        }
        let w = 1;
        while (x + w < row.length && row[x + w]) w++;
        path += `M${x} ${y}h${w}v1h-${w}z`;
        x += w;
      }
    });
    return { d: path, size: qr.size };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}
