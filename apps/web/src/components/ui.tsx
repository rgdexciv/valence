"use client";

import type { ReactNode, SVGProps } from "react";

// ---- icons: one stroke weight (1.5) to sit beside 500-weight labels ---------------------

function Svg({ children, ...p }: SVGProps<SVGSVGElement>) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
      {children}
    </svg>
  );
}

export const Icon = {
  select: () => (
    <Svg>
      <path d="M5 3.5 14.5 10l-4.2 1 -1.4 4.3L5 3.5Z" />
    </Svg>
  ),
  build: () => (
    <Svg>
      <circle cx="6" cy="13.5" r="2.6" />
      <circle cx="14.5" cy="5.5" r="2" />
      <path d="M8 11.7 13 7" />
      <path d="M14.5 12v5M12 14.5h5" />
    </Svg>
  ),
  ring: () => (
    <Svg>
      <path d="M10 2.8 16.2 6.4v7.2L10 17.2 3.8 13.6V6.4L10 2.8Z" />
    </Svg>
  ),
  twist: () => (
    <Svg>
      <path d="M3 10h14" />
      <ellipse cx="10" cy="10" rx="2.8" ry="6" />
      <path d="m11.2 3.2 1.9.9-1.2 1.7" />
    </Svg>
  ),
  arrow: () => (
    <Svg>
      <path d="M3.5 14.5C5 6.5 12 5 16 8.5" />
      <path d="m12.6 8.6 3.6.2.3-3.5" />
    </Svg>
  ),
  erase: () => (
    <Svg>
      <path d="m8 16-4.2-4.2a1.4 1.4 0 0 1 0-2L10.4 3.2a1.4 1.4 0 0 1 2 0l4.4 4.4a1.4 1.4 0 0 1 0 2L10.4 16H8Z" />
      <path d="m7 6.6 6.4 6.4M10.4 16H17" />
    </Svg>
  ),
  atlas: () => (
    <Svg>
      <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H16v12H5.5A1.5 1.5 0 0 0 4 16.5v-12Z" />
      <path d="M4 16.5A1.5 1.5 0 0 0 5.5 18H16M7.5 7h5M7.5 10h3" />
    </Svg>
  ),
  lattice: () => (
    <Svg>
      <path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6L10 2.5Z" />
      <path d="M3.5 6 10 9.5 16.5 6M10 9.5v8" />
    </Svg>
  ),
  lab: () => (
    <Svg>
      <path d="M8 3h4M8.8 3v4.6L4.6 15a1.5 1.5 0 0 0 1.3 2.2h8.2a1.5 1.5 0 0 0 1.3-2.2l-4.2-7.4V3" />
      <path d="M6.6 12.5h6.8" />
    </Svg>
  ),
  table: () => (
    <Svg>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="M3 8h14M3 12h14M7.7 4v12M12.3 4v12" />
    </Svg>
  ),
  close: () => (
    <Svg>
      <path d="m5 5 10 10M15 5 5 15" />
    </Svg>
  ),
  search: () => (
    <Svg>
      <circle cx="9" cy="9" r="5" />
      <path d="m13 13 4 4" />
    </Svg>
  ),
  copy: () => (
    <Svg>
      <rect x="7" y="7" width="9.5" height="9.5" rx="1.5" />
      <path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v6.5A1.5 1.5 0 0 0 5 13h2" />
    </Svg>
  ),
  check: () => (
    <Svg>
      <path d="m4.5 10.5 3.5 3.5 7.5-8" />
    </Svg>
  ),
  download: () => (
    <Svg>
      <path d="M10 3v9.5M6 9l4 4 4-4M4 16.5h12" />
    </Svg>
  ),
  upload: () => (
    <Svg>
      <path d="M10 13V3.5M6 7l4-4 4 4M4 16.5h12" />
    </Svg>
  ),
  frame: () => (
    <Svg>
      <path d="M3.5 7V4.5a1 1 0 0 1 1-1H7M13 3.5h2.5a1 1 0 0 1 1 1V7M16.5 13v2.5a1 1 0 0 1-1 1H13M7 16.5H4.5a1 1 0 0 1-1-1V13" />
      <circle cx="10" cy="10" r="2" />
    </Svg>
  ),
  plus: () => (
    <Svg>
      <path d="M10 4v12M4 10h12" />
    </Svg>
  ),
  panel: () => (
    <Svg>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="M12.5 4v12" />
    </Svg>
  ),
  dock: () => (
    <Svg>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="M7.5 4v12" />
    </Svg>
  ),
  fold: () => (
    <Svg>
      <path d="M3 13.5 10 17l7-3.5M3 10l7 3.5 7-3.5M10 3 3 6.5 10 10l7-3.5L10 3Z" />
    </Svg>
  ),
  flat: () => (
    <Svg>
      <path d="M2.5 12.5 10 16l7.5-3.5L10 9l-7.5 3.5Z" />
      <path d="M10 3v4M8 5.2 10 7l2-1.8" />
    </Svg>
  ),
  trash: () => (
    <Svg>
      <path d="M4 5.5h12M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.7 10a1.5 1.5 0 0 0 1.5 1.4h4.6a1.5 1.5 0 0 0 1.5-1.4l.7-10" />
    </Svg>
  ),
};

/** The Valence mark: a nucleus with its valence shell, two electrons on the ring. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="#35e0d0" strokeWidth="1.6" opacity="0.55" />
      <circle cx="12" cy="12" r="3.1" fill="#35e0d0" />
      <circle cx="19.4" cy="7.8" r="1.9" fill="#e8edf7" />
      <circle cx="4.6" cy="16.2" r="1.9" fill="#ffb84d" />
    </svg>
  );
}

/** Molecular formula with real subscripts: C6H12O6 becomes C₆H₁₂O₆ typographically. */
export function Formula({ value, charge = 0 }: { value: string; charge?: number }) {
  const parts = value.match(/[A-Z][a-z]*|\d+|[^A-Za-z\d]+/g) ?? [];
  return (
    <span>
      {parts.map((p, i) => (/^\d+$/.test(p) ? <sub key={i}>{p}</sub> : <span key={i}>{p}</span>))}
      {charge !== 0 && (
        <sup>
          {Math.abs(charge) > 1 ? Math.abs(charge) : ""}
          {charge > 0 ? "+" : "−"}
        </sup>
      )}
    </span>
  );
}

/** Point group with its subscript: D6h becomes D with 6h lowered. */
export function PointGroup({ value }: { value: string }) {
  const m = /^([A-Z])(∞?\d*[a-z]?)$/.exec(value);
  if (!m) return <span>{value}</span>;
  return (
    <span>
      {m[1]}
      <sub>{m[2]}</sub>
    </span>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-t border-line px-3 py-3 first:border-t-0">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <h2 className="label">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[3px]">
      <span className="text-[13px] text-ink-2">{label}</span>
      <span className="text-right text-[13px] text-ink">{children}</span>
    </div>
  );
}

export function Sheet({
  open,
  from,
  label,
  className,
  children,
}: {
  open: boolean;
  from: "left" | "right" | "bottom" | "center";
  label: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <div role="dialog" aria-label={label} aria-hidden={!open} inert={!open} data-open={open} data-from={from} className={`sheet glass ${className}`}>
      {children}
    </div>
  );
}

export function SheetHeader({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  return (
    <header className="flex items-center gap-2 border-b border-line px-3 py-2">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <div className="ml-auto flex items-center gap-1">
        {children}
        <button className="ctl !px-2" onClick={onClose} aria-label={`Close ${title}`}>
          <Icon.close />
        </button>
      </div>
    </header>
  );
}

/** Element colour as CSS (brightened for dark elements so the swatch reads on the dock). */
export function swatch(color: number): string {
  let r = (color >> 16) & 255;
  let g = (color >> 8) & 255;
  let b = color & 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum < 110) {
    const k = 110 / Math.max(lum, 20);
    r = Math.min(255, r * k);
    g = Math.min(255, g * k);
    b = Math.min(255, b * k);
  }
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
}
