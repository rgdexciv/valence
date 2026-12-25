/** An element's own CPK colour, for balls and other fills. */
export function cpk(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

/** Keep coloured symbols legible on white or light-grey surfaces. */
export function swatch(color: number): string {
  return `color-mix(in srgb, ${cpk(color)} 38%, #14171a)`;
}

const pigments: Record<number, number> = {
  1: 0xe3e4e6, 6: 0x44484e, 7: 0x4a69a0, 8: 0xb83c35, 16: 0xdca636, 17: 0x4b935d,
};

export function pigment(z: number, fallback: number) {
  return pigments[z] ?? fallback;
}
